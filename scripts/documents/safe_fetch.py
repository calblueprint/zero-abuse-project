"""Fetch exactly one admin-selected public article over pinned HTTP(S).

Every hop is validated, resolved, checked against public address space, and
then connected to the checked IP itself (DNS answers are never re-resolved by
the HTTP client). TLS still verifies the certificate for the URL's hostname.
No cookies, proxies, credentials, or retries are used, and links in the page
are never followed. Redirects are re-validated from scratch.
"""
import ipaddress
import signal
import socket
import threading
import time
import zlib
from collections.abc import Callable
from contextlib import contextmanager
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit

import certifi
import urllib3
from urllib3.exceptions import (
    ConnectTimeoutError, HTTPError, NameResolutionError, NewConnectionError,
)

from scripts.scraper.crawler import normalize_url
from scripts.scraper.fetcher import _decode_html
from scripts.scraper.models import FetchedPage

MAX_URL_LENGTH = 2048
MAX_REDIRECTS = 5
MAX_ADDRESSES = 3
MAX_WIRE_BYTES = 5 * 1024 * 1024
MAX_DECODED_BYTES = 10 * 1024 * 1024
CONNECT_TIMEOUT_SECONDS = 5.0
READ_TIMEOUT_SECONDS = 10.0
TOTAL_TIMEOUT_SECONDS = 30.0
USER_AGENT = "ZeroAbuseImporter/0.1 (+single admin-selected public article)"
DEFAULT_PORTS = {"http": 80, "https": 443}
HTML_TYPES = {"text/html", "application/xhtml+xml"}
REDIRECTS = {301, 302, 303, 307, 308}
# Names that never identify a public site, even if a resolver answers for them.
_BLOCKED_SUFFIXES = (
    ".localhost", ".local", ".internal", ".intranet", ".lan", ".home.arpa",
    ".corp", ".private", ".test", ".invalid", ".onion",
)
# Ranges Python may treat as global, or that translate to other address space.
_BLOCKED_NETWORKS = tuple(ipaddress.ip_network(n) for n in (
    "0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.88.99.0/24",
    "198.18.0.0/15", "224.0.0.0/4", "240.0.0.0/4",
    "64:ff9b::/96", "64:ff9b:1::/48", "100::/64", "2001::/23", "2001:db8::/32",
    "2002::/16", "fc00::/7", "fe80::/10", "fec0::/10", "ff00::/8",
))


class UrlImportError(ValueError):
    """A safe, user-facing reason this URL can't be imported."""


class UnsafeDestinationError(UrlImportError):
    """The URL points at, or redirects to, a non-public destination."""


@dataclass(frozen=True, slots=True)
class Target:
    url: str
    scheme: str
    host: str
    port: int
    request_target: str
    host_header: str


def is_public_address(address: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if address.version == 6:
        if address.ipv4_mapped is not None:
            return is_public_address(address.ipv4_mapped)
        if address.scope_id:
            return False
    if (
        not address.is_global or address.is_private or address.is_loopback
        or address.is_link_local or address.is_multicast or address.is_reserved
        or address.is_unspecified
    ):
        return False
    return not any(address in network for network in _BLOCKED_NETWORKS
                   if network.version == address.version)


def parse_target(url: str) -> Target:
    """Validate scheme, credentials, port, and hostname before any network use."""
    if not isinstance(url, str):
        raise UrlImportError("Enter an HTTP or HTTPS article URL.")
    url = url.strip()
    if not url or len(url) > MAX_URL_LENGTH:
        raise UrlImportError("Enter an HTTP or HTTPS URL up to 2,048 characters.")
    if any(ord(c) < 0x21 or ord(c) == 0x7F or c in "\\" for c in url):
        raise UrlImportError("URLs can't contain spaces, control characters, or backslashes.")
    try:
        parsed = urlsplit(url)
        port = parsed.port
    except ValueError as exc:
        raise UrlImportError("Enter a valid HTTP or HTTPS URL.") from exc
    scheme = parsed.scheme.lower()
    if scheme not in DEFAULT_PORTS:
        raise UrlImportError("Only HTTP and HTTPS URLs can be imported.")
    if "@" in parsed.netloc or parsed.username is not None or parsed.password is not None:
        raise UrlImportError("URLs with usernames or passwords can't be imported.")
    if port is not None and port != DEFAULT_PORTS[scheme]:
        raise UnsafeDestinationError("Only standard web ports (80 for HTTP, 443 for HTTPS) are allowed.")
    host = (parsed.hostname or "").rstrip(".")
    if not host:
        raise UrlImportError("Enter a URL with a hostname.")
    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        literal = None
        try:
            host = host.encode("idna").decode("ascii").lower()
        except UnicodeError as exc:
            raise UrlImportError("Enter a valid hostname.") from exc
        labels = host.split(".")
        if (
            len(host) > 253 or len(labels) < 2
            or any(not label or len(label) > 63 for label in labels)
            or host == "localhost" or host.endswith(_BLOCKED_SUFFIXES)
            # Numeric hosts like 2130706433 or 0x7f.1 are IP encodings, not names.
            or all(label.isdigit() or label.lower().startswith("0x") for label in labels)
            or labels[-1].isdigit()
        ):
            raise UnsafeDestinationError("This URL doesn't point to a public website.")
    if literal is not None and not is_public_address(literal):
        raise UnsafeDestinationError("This URL doesn't point to a public website.")
    try:
        normalized = normalize_url(url)
    except ValueError as exc:
        raise UrlImportError("Enter a valid HTTP or HTTPS URL.") from exc
    parts = urlsplit(normalized)
    request_target = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
    port = DEFAULT_PORTS[scheme]
    bracketed = f"[{host}]" if literal is not None and literal.version == 6 else host
    return Target(normalized, scheme, host, port, request_target, bracketed)


Resolver = Callable[..., list]


def resolve_public(target: Target, resolver: Resolver = socket.getaddrinfo,
                   allowed: Callable[..., bool] = is_public_address) -> list[str]:
    """Every answer must be public, so a mixed record set can't slip through."""
    try:
        literal = ipaddress.ip_address(target.host)
    except ValueError:
        literal = None
    if literal is not None:
        addresses = [literal]
    else:
        try:
            records = resolver(target.host, target.port, type=socket.SOCK_STREAM,
                               proto=socket.IPPROTO_TCP)
        except (OSError, UnicodeError) as exc:
            raise UrlImportError("Couldn't find that website. Check the URL.") from exc
        addresses = []
        for record in records:
            try:
                address = ipaddress.ip_address(str(record[4][0]))
            except ValueError as exc:
                raise UnsafeDestinationError("This URL doesn't point to a public website.") from exc
            if address not in addresses:
                addresses.append(address)
    if not addresses or not all(allowed(address) for address in addresses):
        raise UnsafeDestinationError("This URL doesn't point to a public website.")
    return [str(address) for address in addresses[:MAX_ADDRESSES]]


def _pool(target: Target, address: str):
    """Connect to the vetted IP; SNI and certificate checks use the hostname."""
    common = {"port": target.port, "maxsize": 1, "block": False, "retries": False}
    if target.scheme == "https":
        return urllib3.HTTPSConnectionPool(
            address, cert_reqs="CERT_REQUIRED", ca_certs=certifi.where(),
            server_hostname=target.host, assert_hostname=target.host, **common,
        )
    return urllib3.HTTPConnectionPool(address, **common)


class _Deadline(BaseException):
    """Escapes blocking DNS/socket calls; converted at the fetch boundary."""


@contextmanager
def _wall_clock(seconds: float):
    """Bound slow-drip responses and DNS in the CLI's main thread."""
    usable = (threading.current_thread() is threading.main_thread()
              and hasattr(signal, "setitimer")
              and signal.getitimer(signal.ITIMER_REAL) == (0.0, 0.0))
    if not usable:
        yield
        return

    def expire(_signum, _frame):
        raise _Deadline()

    previous = signal.signal(signal.SIGALRM, expire)
    try:
        signal.setitimer(signal.ITIMER_REAL, seconds)
        yield
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous)


def _read_body(response, deadline: float, clock) -> bytes:
    encoding = (response.headers.get("Content-Encoding") or "identity").strip().lower()
    if encoding in {"gzip", "x-gzip"}:
        decoder = zlib.decompressobj(16 + zlib.MAX_WBITS)
    elif encoding == "deflate":
        decoder = zlib.decompressobj(32 + zlib.MAX_WBITS)
    elif encoding in {"", "identity"}:
        decoder = None
    else:
        raise UrlImportError("The site sent an unsupported compressed response.")
    length = response.headers.get("Content-Length")
    if length and length.strip().isdigit() and int(length) > MAX_WIRE_BYTES:
        raise UrlImportError("This page is too large to import.")
    wire, body = 0, bytearray()
    try:
        for chunk in response.stream(16 * 1024, decode_content=False):
            if clock() > deadline:
                raise UrlImportError("The site took too long to respond.")
            wire += len(chunk)
            if wire > MAX_WIRE_BYTES:
                raise UrlImportError("This page is too large to import.")
            if decoder is None:
                body.extend(chunk)
            else:
                body.extend(decoder.decompress(chunk, MAX_DECODED_BYTES - len(body) + 1))
                if decoder.unconsumed_tail:
                    raise UrlImportError("This page is too large to import.")
            if len(body) > MAX_DECODED_BYTES:
                raise UrlImportError("This page is too large to import.")
        if decoder is not None:
            body.extend(decoder.flush())
    except zlib.error as exc:
        raise UrlImportError("The site sent a corrupt compressed response.") from exc
    if len(body) > MAX_DECODED_BYTES:
        raise UrlImportError("This page is too large to import.")
    return bytes(body)


def _request(target: Target, addresses: list[str], deadline: float, clock, pool_factory):
    last_error = None
    for address in addresses:
        remaining = deadline - clock()
        if remaining <= 0:
            raise UrlImportError("The site took too long to respond.")
        pool = pool_factory(target, address)
        try:
            response = pool.urlopen(
                "GET", target.request_target,
                headers={
                    "Host": target.host_header,
                    "User-Agent": USER_AGENT,
                    "Accept": "text/html,application/xhtml+xml;q=0.9",
                    "Accept-Encoding": "gzip, deflate",
                    "Connection": "close",
                },
                redirect=False, retries=False, preload_content=False,
                decode_content=False, assert_same_host=False,
                timeout=urllib3.Timeout(
                    connect=min(CONNECT_TIMEOUT_SECONDS, remaining),
                    read=min(READ_TIMEOUT_SECONDS, remaining),
                ),
            )
            return pool, response
        except (NewConnectionError, ConnectTimeoutError, NameResolutionError) as exc:
            pool.close()
            last_error = exc
        except Exception:
            pool.close()
            raise
    raise UrlImportError("Couldn't connect to that website.") from last_error


def fetch_article_html(
    url: str, *, resolver: Resolver = socket.getaddrinfo,
    allowed: Callable[..., bool] = is_public_address,
    pool_factory=_pool, clock=time.monotonic,
    total_timeout: float = TOTAL_TIMEOUT_SECONDS,
) -> FetchedPage:
    """Return one HTML page and its final URL. Raises UrlImportError otherwise."""
    target = parse_target(url)
    deadline = clock() + total_timeout
    try:
        with _wall_clock(total_timeout):
            for hop in range(MAX_REDIRECTS + 1):
                addresses = resolve_public(target, resolver, allowed)
                pool, response = _request(target, addresses, deadline, clock, pool_factory)
                try:
                    if response.status in REDIRECTS:
                        location = response.headers.get("Location")
                        if not location:
                            raise UrlImportError("The site sent a redirect without a destination.")
                        if hop == MAX_REDIRECTS:
                            raise UrlImportError("The URL redirected too many times.")
                        target = parse_target(urljoin(target.url, location.strip()))
                        continue
                    if response.status != 200:
                        raise UrlImportError(f"The site responded with HTTP {response.status}.")
                    content_type = response.headers.get("Content-Type", "")
                    media_type = content_type.split(";", 1)[0].strip().lower()
                    if media_type and media_type not in HTML_TYPES:
                        raise UrlImportError("This URL isn't an HTML article. Use Via PDF for documents.")
                    body = _read_body(response, deadline, clock)
                    if not body.strip():
                        raise UrlImportError("The page was empty.")
                    return FetchedPage(target.url, _decode_html(body, content_type), content_type)
                finally:
                    response.release_conn()
                    response.close()
                    pool.close()
    except _Deadline as exc:
        raise UrlImportError("The site took too long to respond.") from exc
    except (HTTPError, OSError) as exc:
        # TLS, protocol, and read timeout failures. Details stay out of the UI.
        raise UrlImportError("Couldn't load that page securely.") from exc
    raise UrlImportError("The URL redirected too many times.")
