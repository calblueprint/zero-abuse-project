# Callable article ingestion

`ingest_url()` and `ingest_source()` connect the existing scraper to Carolyn's
`extract_intelligence()` and save relevant, validated intelligence records to PostgreSQL.
There is no ingestion CLI. Call these functions from Python application code or a job.

Install the repository's Python requirements. Set `DATABASE_URL` and
`CRAWL_INTEL_API_KEY` (the Gemini API key used by the extractor).
Environment files are loaded by the caller, not as a side effect of importing
this package. For example, from code running at the repository root:

```python
import json
from dotenv import load_dotenv
from scripts.ingestion import ingest_url, ingest_source

load_dotenv(".env.local")

# Pick an existing source UUID from the sources table.
source_id = "YOUR_SOURCE_UUID"

# Process exactly one article, linked to that source.
summary = ingest_url("https://example.com/news/story", source_id)
print(json.dumps(summary.to_dict(), indent=2))

# Or crawl from that source's base_url, then process the discovered articles.
summary = ingest_source(source_id, max_articles=10, max_depth=2)
print(json.dumps(summary.to_dict(), indent=2))
```

Both calls return an `IngestionSummary`; neither prints on its own. `to_dict()`
returns JSON-compatible counts, per-page outcomes, visited URLs, timestamp-update
status, and run errors. For example:

```json
{
  "saved": 2,
  "skipped": 1,
  "failed": 1,
  "irrelevant": 0,
  "source_id": "YOUR_SOURCE_UUID",
  "pages": [
    {"url": "https://example.com/news/down", "status": "failed", "stage": "fetch", "message": "HTTP 500", "item_id": null},
    {"url": "https://example.com/news/old", "status": "skipped", "stage": "cache_check", "message": "Unchanged article already processed.", "item_id": null},
    {"url": "https://example.com/news/a", "status": "saved", "stage": "save", "message": null, "item_id": "ITEM_A_UUID"},
    {"url": "https://example.com/news/b", "status": "saved", "stage": "save", "message": null, "item_id": "ITEM_B_UUID"}
  ],
  "visited_urls": ["https://example.com/news", "https://example.com/news/down", "https://example.com/news/old", "https://example.com/news/a", "https://example.com/news/b"],
  "last_crawled_at_updated": true,
  "run_errors": []
}
```

## Flow and outcomes

- `ingest_url()` calls `scrape_url()` and passes the extracted `Article` to
  `process_article()`. Even saved URLs are fetched so changed text can be detected.
- `ingest_source()` loads the source's `base_url`, calls `crawl_site()`, and then
  calls `process_article()` for each returned article. The crawl completes before
  intelligence extraction starts. Source records explicitly marked inactive are rejected.
- `process_article()` checks the processing cache using the final URL (including
  redirect destinations), content fingerprint, and assessment configuration. A
  cache miss calls `screen_article()` with a bounded preview. Only a clear rejection
  stops there; other results proceed to `extract_intelligence()`. The save requires
  the full assessment to explicitly mark content relevant. Successful decisions
  from either stage are cached.
- The default `PostgresRepository` writes into the existing `itel_items` table,
  assigning the supplied `source_id`, final URL, publication date, insertion
  timestamp, extracted title, summary (`tldr`), and classifications.

**Saved** means the insert transaction committed. **Skipped** means the normalized
URL already exists in `itel_items`, regardless of source. **Failed** means a page
could not be accessed, fetched, extracted, checked, or saved. A
failed page does not stop other pages. Each save uses a separate transaction.
**Irrelevant** means the model assessed the content as unrelated or discovery-only;
it is not a duplicate or processing failure. Expected intelligence failures carry the extractor's safe explanation; unexpected
exceptions expose only their type. Debug logging retains their tracebacks.

Source crawling retains existing hostname, robots, redirect, public-address,
request-delay, and depth restrictions. A crawl stops at whichever limit comes first:
`max_articles` (default 20) counts new or changed articles, the ones that need a
model call, and `max_pages` (default 100) counts every attempted page, including
listings, failed requests, and articles already processed or saved. Neither is a target
number of saved articles. The seed is depth zero. Listing pages are traversed without becoming
intelligence records. Custom `article_filter` and `follow_filter` functions can
be passed to `ingest_source()` for publishers with different URL structures.
Discovery-only pages and links excluded by crawl policy are not counted as skipped.
Irrelevant pages have a separate `irrelevant` status and count, with the
assessment's reason. They never reach the database insert. The repository also
rejects irrelevant results if called directly.

`ingest_source()` records a UTC completion timestamp in `sources.last_crawled_at`
after article processing finishes. It writes `sources.last_crawl_succeeded` in
the same transaction as the run record in `source_crawl_runs`. A completed run
succeeds if no pages failed, including when
the crawl found no articles. A failed write is returned in `run_errors`, leaving
page counts intact. `ingest_url()` leaves the source-wide fields alone. Invalid source IDs,
missing sources/base URLs, inactive sources, invalid limits, and configuration
errors raise before a completed crawl and do not advance the timestamp.

## Collection methods

Each source row says how `ingest_source()` finds its articles. Apply migration
`0020_source_collection` first; existing sources default to `crawl` and behave as before.

| `collection_method` | Reads | Then |
|---|---|---|
| `crawl` (default) | `base_url`, following links | Scrapes every article page it reaches |
| `feed` | RSS or Atom at `collection_url` | Scrapes each new entry's page |
| `sitemap` | Sitemap or sitemap index at `collection_url` | Scrapes pages edited recently |
| `api` | The adapter named in `collection_config` | Uses the text the API returns |

`feed`, `sitemap` and `api` sources skip every link already in `processed_pages`
before requesting it, and take at most `max_articles` new links per run. Page requests
keep the crawler's robots.txt, delay, redirect and public-address rules. A feed,
sitemap or API that cannot be read is recorded as a failed run.

`collection_config` (JSON) settings, all optional except `adapter`:

- `keywords`: keep an entry whose link, title, summary or text contains any of them.
  For a sitemap, which has links only, use a path such as `"/blog/"`.
- `topics`: keep an entry the API tagged with any of them. An entry matching
  either `topics` or `keywords` is kept; with neither set, everything is kept.
- `max_age_days`: ignore entries dated earlier (default 14). Sitemap pages
  without a `lastmod` date are ignored.
- `adapter`: which API reader to use. `doj` reads justice.gov press releases
  (no key) and needs no `collection_url`. `pages` sets how many pages of 50 it reads (default 2).

`content_policy` is `full_text` (default) or `summary_only`. A `summary_only`
source's pages are never requested: the model reads only the summary or title its
feed or API announced. Use it where a site publishes a feed but blocks page requests.

```sql
UPDATE sources SET collection_method = 'api',
  collection_config = '{"adapter": "doj", "topics": ["Project Safe Childhood"],
                        "keywords": ["child exploitation", "sextortion"]}'
WHERE name = 'DOJ — Project Safe Childhood';
```

To add a keyed API, add a reader and its default address to `API_ADAPTERS` in
`scripts/scraper/connectors.py`. Gzipped sitemaps are not read.
## Choosing the daily crawl's model

`python -m scripts.ingestion.run_daily` uses Gemini (`gemini-3.5-flash-lite`) with
these settings (locally in `.env.local`, in GitHub Actions as the
`CRAWL_INTEL_API_KEY` secret and repository variables for the rest):

- `CRAWL_INTEL_API_KEY`: the Gemini API key (required).
- `CRAWL_INTEL_BASE_URL`: optional; another OpenAI-compatible endpoint.
- `CRAWL_INTEL_MODEL`: optional; the model ID to request.
- `CRAWL_INTEL_REQUESTS_PER_MINUTE`: spaces requests apart to stay under a
  provider's per-minute limit. Each new page costs up to two requests.

Changing the model changes the cache fingerprint, so every cached page is assessed
once more. PDF and URL imports use the same settings (see
`scripts/documents/README.md`).

## Matching articles to existing items

Apply migration `0021_item_articles_embeddings` first. A relevant article is no
longer always a new item. After the relevance decision, `process_article()`:

1. **Checks for known text** (`dedup.py`). The same address and text is skipped;
   the same text at a new address is attached to the existing item as another
   source, with no model call; changed text at an attached address updates that
   address's item.
2. **Finds similar items** (`embeddings.py`). The title, summary and identifying
   facts are embedded and compared with stored item embeddings. Up to five items
   scoring at least 0.45 on any one of the three become candidates.
3. **Decides** (`matcher.py`). The model compares the article with the candidates
   and answers `match_found`, `no_match` or `uncertain`, with a short reason.
4. **Writes once** (`merger.py`, `repository.py`). A match merges facts, labels
   and locations into the item, rewrites its title, summary and description, and
   re-embeds it. No match creates a new item. An uncertain match also creates a
   new item, because nothing in the app reviews uncertain matches yet: its
   article row keeps the model's reason and marks the suggested item, so a
   review screen can later offer to merge the two.

Each article is one row in `item_articles` with its hash, extraction and match
details. The article's text is not stored. Outcomes carry an `action`
(`created_item`, `matched_item`, `updated_item`, `linked_source`, `unchanged`)
and the `match_decision` behind it. Archived items and uploaded documents are
never candidates.

Matching and merging use the same model as extraction and have their own
30-second window per page. Embeddings use `CRAWL_INTEL_EMBEDDING_MODEL` on the
crawl's endpoint (`gemini-embedding-001` when unset); the
model must return 1,536 values, the size of the stored vectors. Items saved
before this existed have no embeddings: run
`python -m scripts.ingestion.backfill_embeddings` once so new articles can match
them. Those older items are never rewritten when their own page is crawled again.

Not handled: two workers ingesting different articles about one story at the same
time can both create items, and nothing in the app yet lists uncertain matches.

## Per-page model deadline

On a cache miss, screening and full assessment share a 30-second wall-clock
budget, including provider retries and response parsing. The budget excludes
crawling and database writes. A timed-out page is reported as failed and is not
cached; the crawler continues and can retry the page if it rediscovers it later.
Run synchronous ingestion on the main thread on macOS or Linux, without an
active `ITIMER_REAL` timer.

## Short screening

On a cache miss, `screen_article()` sends only the title (up to 256 characters),
meta description (up to 512 characters), and opening extracted text (up to 1,200
characters). These are character limits, not token counts. The model returns a
`decision` (`irrelevant`, `potentially_relevant`, or `uncertain`) and a short `reason`.
Output is capped at 128 tokens. A clear `irrelevant` decision is cached and returned
with outcome stage `screening`, without requesting full intelligence or saving an item.

Both `potentially_relevant` and `uncertain` proceed to the existing full-text call.
Expected screening errors (provider errors, invalid output, or exhausted parsing)
also proceed to the full call; they are never treated as rejection. The short call
does not repeat malformed output, but retains the existing one-time JSON-format
fallback and underlying SDK transport retry behavior. Programming errors still
surface as page failures instead of silently changing the decision.

By default screening uses the same requested `model` and client as full extraction.
Pass `screening_model=` to either ingestion function to use another supported model
for the short call. That changes the cache fingerprint too. Cache hits make no model
calls. A clear rejection normally needs one short call; an accepted or uncertain
preview normally needs a short call plus a full call, excluding retries/fallback.
This reduces tokens when many pages are rejected, but savings and recall depend on
the source and model. Missing metadata is allowed and uncertainty should pass through.

## Full relevance contract

One structured model call returns `relevance` (`relevant` or `irrelevant`), a
nonblank `relevance_reason`, and `intelligence`. Relevant pages require the existing
validated intelligence object; irrelevant pages require `intelligence: null`.
Missing or inconsistent decisions fail validation and are not stored. Program
classifications are independent labels, not the admission rule.

The rubric includes child abuse prevention/protection, sexual abuse/exploitation,
related investigation and justice, and survivor support. News, research, guidance,
policy, and resources can qualify. General crime, AI, parenting, and education
without a concrete connection do not. Listings are rejected even when their links
mention relevant subjects. The decision is based on extracted page text and may be
wrong; provider quality should be evaluated with labeled examples before a large run.

The default crawl depth is now 2. Ordinary HTML paths are candidates, while known
listings and bounded pagination are used for discovery. No existing database records
are reclassified or deleted.

## Persistence boundaries

Apply the Drizzle migrations through `0017_cache_processed_pages` before deploying
this ingestion worker. Geography is written to `item_locations` in the same transaction
as the item. Each row preserves raw JSON and the supported standardized fields;
uncertain locations keep their resolution status. The original `geography`
column remains intact for compatibility. Other classification lists still use
JSON strings in varchar columns.

After the migration, run `python -m scripts.ingestion.backfill_locations` from the
project root. It loads `.env.local`, processes 100 items at a time, and skips items
that already have location rows. Each item commits independently, so interrupted
runs can resume. Unsupported legacy values remain unchanged and use the legacy
filter fallback. Backfill re-resolves stored location mentions; it makes no LLM
or network requests. It cannot recover locations absent from the stored data.

The existing Geography filter matches country codes, state codes, county names,
city names, and regions using `EXISTS`, so matching multiple locations never
duplicates an item. Selections within Geography use OR, as before. Separate
country/state/city controls and geographic sorting are not implemented here.

The location table has RLS enabled with no public API policies, matching the
existing server-only data access. Browser clients cannot read or write it directly.

There is no database column for the extractor's
`description`, article body, or author, so this adapter does not persist those fields.



The separate `processed_pages` table stores website processing decisions.

Duplicate checks normalize URLs using the crawler's existing rules. They do not
merge canonical tags, tracking parameters, or trailing-slash variants. An
additional check under a PostgreSQL transaction advisory lock prevents duplicate
saves by workers using this adapter. Other database writers must cooperate with
that locking convention; there is no new database uniqueness constraint.

## Processing cache

Apply the new `0017_cache_processed_pages` migration with `pnpm db:migrate` before
using this version of ingestion. The migration creates a table with RLS enabled
and no browser-client policies; use the existing trusted backend database connection.
No tables are created automatically by the Python code.

The cache keeps one row per normalized final URL: a SHA-256 hash of extracted text,
title, and meta description,
the assessment configuration fingerprint, relevance decision/reason, and assessment
timestamp. Article text and raw HTML are not stored in this table. The configuration
fingerprint includes both requested model IDs, prompts, output schemas, and screening limits;
changing any of these causes reassessment. It cannot detect a provider silently
changing the model behind the same ID.

After fetching and extracting text:

- Unchanged irrelevant pages return `irrelevant` with the cached reason.
- Unchanged relevant pages with a saved library item return `skipped`.
- Changed text or preview metadata, changed configuration, or a missing cache row runs screening again.
- If a cached relevant item's library record was removed, it is assessed again.

Cache hits use the `cache_check` outcome stage. Both ingestion entry points share
this behavior. This saves model requests, not HTTP requests. Existing library URLs
without cache entries are assessed once to populate the cache. The existing
duplicate protection still prevents another insert; library entries are not
rewritten or deleted if their text or relevance changes.

Fetch/model failures and failed item saves are not cached, allowing retries. An
irrelevant decision is complete only after its cache write succeeds. A cache write
failure after an item has already committed preserves its saved outcome and adds a
warning in the page's message; a later run may reassess it. Concurrent runs can both
assess the same uncached page; this cache does not add a distributed work queue.

## Calling from another application

You may pass `repository=` (implementing the `Repository` protocol) and `client=`
(the Instructor client accepted by `extract_intelligence()`) to either function.
Pass `model=` to override the extractor's Gemini default, and
optionally `screening_model=` to choose a separate model for the short preview call.
The pipeline closes resources it creates; caller-supplied resources stay open.
Use a dedicated database connection for each concurrently running ingestion call.
`PostgresRepository(connection)` requires an idle connection with `autocommit=True`;
connections with autocommit disabled or an open transaction are rejected.
Custom repositories must also implement `get_processed_page()` and
`record_processing()` using the exported `ProcessedPage` record.
No credentials are loaded, connections opened, or requests made on import.

## Offline verification

```bash
for suite in ingestion scraper intelligence; do
  python -B -m unittest discover -s "tests/$suite" || exit
done
```

These tests use fixture HTTP responses, mocked intelligence extraction, and test
repositories. Live integration tests are skipped by default.
