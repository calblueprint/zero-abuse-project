"""Sanitized identifiers for public crawl diagnostics."""

import os
import re
from urllib.parse import urlsplit


def safe_message(message):
    text = str(message)
    for key in ("DATABASE_URL", "OPENAI_API_KEY"):
        secret = os.getenv(key)
        if secret:
            text = text.replace(secret, "[REDACTED]")
    return re.sub(r"https?://[^\s<>\"']+", "[URL omitted]", text)[:1000]


def page_address(url):
    """Keep the hostname and path; omit scheme, credentials, query, and fragment."""
    try:
        parsed = urlsplit(url)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            return "[invalid URL]"
        return safe_message(parsed.hostname + (parsed.path or "/"))
    except ValueError:
        return "[invalid URL]"
