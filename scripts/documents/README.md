# Temporary document imports

Approved admins can import a PDF from Library → Incidents → New incident → Via PDF.
The upload endpoint and parser also support TXT, DOCX, and EPUB. Admins can also
import one public web article from **New incident → Via URL** (see below).
**Create incident** runs extraction and saves one intel item with its supported
classification tags. The upload dialog closes after submission. A toast reports
completion and offers **Open incident** in the same tab. You can navigate to other
signed-in pages while it runs.
Select **ZAP only (admins only)** to restrict the new incident to approved admins.
Restricted incidents are excluded from the member library, search, recent activity,
and shared patterns. Apply `0019_admin_only_incidents` before using this option.
Documents do not need to pass a relevance filter.
Uploaded documents bypass relevance checking.

Websites retain preview screening,
full relevance assessment, and the processing cache. Document imports use the shared
structured-output helper with the raw `ExtractedIntelligenceItem` schema and the shared geography resolver, so website
relevance decisions and the URL processing cache are never used for uploads.
Both inputs save through the same Python repository item writer. The Next.js
upload endpoint handles authentication and validation, then delegates processing
and persistence to Python.

## Setup

Install `requirements.txt` into the project's `.venv` and apply migration
`0018_ephemeral_document_intel` with `pnpm db:migrate` before deploying this code,
including the daily crawler. Set `DATABASE_URL` on the host. PDF imports are
available to admins without a feature flag and use the daily crawl's model
settings (`CRAWL_INTEL_BASE_URL`, `CRAWL_INTEL_API_KEY`, `CRAWL_INTEL_MODEL`,
`CRAWL_INTEL_REQUESTS_PER_MINUTE`; see `scripts/ingestion/README.md`), currently
Gemini. On Gemini's free tier, Google may use what it is sent to improve its
products, uploaded documents included; a key on a paid Gemini plan doesn't.
`DOCUMENT_PYTHON` can point to an
absolute interpreter path; otherwise the app uses `.venv/bin/python`.

### Where the Python runs

- **Vercel (production and previews).** Vercel's Node.js runtime has no Python,
  so the upload route forwards the checked upload to the project's Python Function,
  `api/document_worker.py` (configured in `vercel.json`: 300 s, test and frontend
  files excluded). Vercel installs `requirements.txt` for it and uses Python 3.12
  (`.python-version`). Set these in Vercel for Production and Preview, then redeploy:
  - `DOCUMENT_WORKER_SECRET`: a random value of at least 32 characters
    (`openssl rand -hex 32`). The worker refuses calls without it.
  - `DATABASE_URL` and the `CRAWL_INTEL_*` model settings, as above. The Python
    Function reads the same project variables.
  - Previews behind Vercel Deployment Protection: turn on **Protection Bypass for
    Automation** so the app can call its own worker (`VERCEL_AUTOMATION_BYPASS_SECRET`
    is then sent automatically).

  The worker URL comes from Vercel's own variables (the production domain in
  production, the deployment URL in previews), never from request headers.
  `DOCUMENT_WORKER_URL` overrides it. The worker endpoint is public on the
  deployment but rejects any request without the secret; the admin, same-origin,
  and validation checks stay in the Next.js route.
- **Local development and other Node hosts with Python.** Leave
  `DOCUMENT_WORKER_URL` unset and don't set `VERCEL`. The route runs
  `.venv/bin/python` (or `DOCUMENT_PYTHON`) in a subprocess as before.

Browser uploads are limited to 4 MiB plus bounded multipart overhead, below
Vercel's 4.5 MB request cap; the worker receives the raw file bytes.

## Processing and retention

The browser sends a bounded multipart request to an authenticated, same-origin
route. File bytes are passed to an isolated Python process over stdin. No source
file, extracted full text, section findings, or request body is written to disk or
the database by this feature. Text is sent to the daily crawl's model provider
(Gemini) for extraction, under its terms (the free tier may use requests to
improve Google's products).
Confirm provider approval before accepting internal materials; local deletion does
not change provider policies.

The subprocess has a 240-second wall timeout and up to 120 seconds of CPU time.
Linux workers also enforce a 768 MB data limit. On Vercel, the Python Function's
300-second limit and memory size apply instead, and the route stops waiting
after 280 seconds. macOS does not support this memory
limit, so it uses the CPU and wall timeout along with the file/text size limits. At most two document subprocesses run per Node instance. EPUB chapters
are read in spine order directly from ZIP; chapter links and external resources are
never fetched. DOCX paragraphs and tables are read in order. Scanned/empty PDF pages
require OCR, which is not included. Parser limits: 8 MiB, 300 PDF pages, 120,000 extracted
characters, 2,000 ZIP entries, and 32 MB expanded ZIP contents.

Documents up to 12,000 characters go directly to validated intel
extraction. Longer documents are summarized section by section, with every section
contributing to the final intel item. There is no relevance decision or rejection;
unsupported classifications remain empty. Any section failure aborts the import
rather than saving an incomplete summary. The application stores only the generated
intel item, supplied source URL/date, filename, SHA-256 file hash, and normal
source/audit timestamps. A source URL is optional; unknown publication dates remain
unknown. Library cards without URLs have no source-download action.

All new imports use one **Uploaded documents** source. It is created lazily with a
stable UUID by the repository, inside the first item's transaction. A database lock
serializes first-time creation across workers; an item failure rolls back source
creation too. Later imports reuse that source and create only intel items. The
source's `added_by` identifies its initial creator, rather than each document's
uploader. Existing per-document sources from earlier versions are left intact.
No additional schema migration is required for this refactor.

Identical file bytes are deduplicated against saved intel items, including concurrent
saves (transaction lock and unique hash constraint). Modified files or differently
encoded copies may produce a new item. Failed uploads leave no row.
There is no durable queue or retry payload: keep the browser tab open and avoid
reloading it until completion. After failure or interruption, upload the file again. No temporary file cleanup job
is needed because this implementation never creates temporary files.

## Via URL

**Via URL** imports exactly one public HTML article. It reuses the PDF dialog
styles, the visibility option, the in-tab import state and completion toast, the
document model and prompt, and the shared item writer. Links on the page are
never followed, and there is no relevance screening (the admin chose the page).

Flow: the browser posts `{url, adminOnly}` as JSON (at most 4 KiB) to the
same-origin `/intelligence/import-url` route, which requires an approved admin and
the same `CRAWL_INTEL_*` model settings as PDFs. The route rejects non-HTTP(S)
schemes, credentials, nonstandard ports, and control characters, then runs
`scripts.documents.url_cli` the way PDFs run: in its own process with the request
on stdin, or on Vercel in `api/document_worker.py` (marked `X-Import-Kind: url`).
URL and PDF imports share the two-process limit per Node instance.

Outbound safety (`scripts/documents/safe_fetch.py`), enforced in Python for every
request, including each redirect:

- Only `http` on port 80 and `https` on port 443; no usernames or passwords,
  whitespace, control characters, or backslashes; URLs up to 2,048 characters.
- Hostnames must be multi-label DNS names. `localhost`, `.local`, `.internal`,
  `.home.arpa`, and similar names, and numeric IP encodings such as `2130706433`
  or `0x7f.1`, are rejected.
- The host is resolved once per hop and every answer must be a public unicast
  address. Loopback, private, link-local (including cloud metadata), CGNAT,
  multicast, reserved, documentation, benchmark, IPv4-mapped, NAT64, 6to4, and
  Teredo addresses are rejected. The connection then goes to the vetted IP itself,
  so the HTTP client never re-resolves the name; the `Host` header, TLS SNI, and
  certificate verification (certifi CA bundle) use the original hostname.
- At most 5 redirects, each validated and resolved from scratch.
- No cookies are stored or sent, no auth headers, no retries, and environment
  proxy settings are ignored.
- 5 MiB on the wire and 10 MiB after gzip/deflate decoding (other encodings are
  rejected); only `200` HTML/XHTML responses are read.
- 5 s connect and 10 s read timeouts, and a 30 s wall clock for DNS and all hops;
  the parent process also kills the worker after 240 s.

Persistence: the page goes through the crawler's Trafilatura extractor, then the
title, description, and text (up to 120,000 characters) go through the same
extraction path as documents. The item is saved as a normal web item under a
shared **Imported links** source (stable UUID, type `document`, created lazily
like **Uploaded documents**). Dedup uses the crawler's normalized URL, both before
fetching (no request or model call for a known URL) and after redirects, under the
same advisory lock as the crawler. The crawler skips imported articles, and
imports skip crawled ones. Provenance is the final URL after redirects and the
article's own publication date when the page declares one. No HTML or article text
is stored. **ZAP only** works as it does for PDFs. The daily crawl skips sources
without a `base_url`, such as these two shared import sources.

Hosted runtime requirements, in addition to the PDF requirements above:

- The Python worker needs outbound DNS and direct TCP 80/443 to the public
  internet. A host that requires an HTTP proxy for egress isn't supported, since
  proxies are deliberately bypassed.
- Where possible, also block private ranges and metadata endpoints at the network
  layer (VPC egress rules). The application checks are the primary control; this
  is defense in depth.
- `urllib3` and `certifi` are pinned in `requirements.txt`. Keep the CA bundle
  current.
- The route's file tracing includes the same Python sources as the upload route.

Limitations: pages that need JavaScript, a login, or a paywall, and non-HTML
URLs (use Via PDF), can't be imported. Pages whose DNS mixes public and private
answers are rejected. A URL already saved by the crawler shows as a duplicate even
if the page changed.

## Verification

```sh
.venv/bin/python -B -m unittest tests.documents.test_documents tests.documents.test_persistence tests.documents.test_worker tests.documents.test_url_import -v
pnpm run tsc
pnpm run lint
```

Tests cover all formats, malformed/oversized files, archive limits, table/chapter
order, scanned PDFs, direct extraction of unrelated documents, full-document summaries, shared source reuse, transactional rollback, shared item
field mapping, and safe subprocess failures without external
provider calls. A live model/database smoke test requires configured credentials
and a test admin account. On a configured preview backed by a disposable database,
import a synthetic PDF with no source URL from Library → Incidents. Verify it appears
without a source link, reupload it to verify deduplication, then sign in as an approved
non-admin and verify the form is hidden and the upload endpoint denies the request.
