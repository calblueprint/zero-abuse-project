import io
import json
import os
import unittest
from contextlib import redirect_stdout
from unittest.mock import MagicMock, patch

from scripts.ingestion import run_daily
from scripts.ingestion.models import IngestionSummary, PageOutcome


class DailyCrawlTests(unittest.TestCase):
    def run_batch(self, outcomes):
        repository = MagicMock()
        repository.connection.execute.return_value.fetchall.return_value = [
            (str(index), f"Publisher {index}") for index in range(len(outcomes))
        ]
        output = io.StringIO()
        with (
            patch.object(run_daily, "load_dotenv"),
            patch.object(run_daily.PostgresRepository, "from_environment", return_value=repository),
            patch.object(run_daily, "ingest_source", side_effect=outcomes) as ingest,
            redirect_stdout(output),
        ):
            status = run_daily.main()
        events = [json.loads(line) for line in output.getvalue().splitlines()[1:]]
        repository.close.assert_called_once()
        self.assertEqual(ingest.call_count, len(outcomes))
        return status, events, output.getvalue()

    def test_page_failure_logs_stage_and_continues_to_empty_source(self):
        failed = IngestionSummary("0", pages=[
            PageOutcome("https://example.com/private?token=hidden#secret", "failed", "access", "Blocked by robots.txt"),
        ], visited_urls=["https://example.com/private"])
        status, events, raw = self.run_batch([failed, IngestionSummary("1")])
        self.assertEqual(status, 1)
        failure = next(event for event in events if event["event"] == "page_failed")
        self.assertEqual(failure["source_name"], "Publisher 0")
        self.assertEqual(failure["stage"], "access")
        self.assertEqual(failure["message"], "Blocked by robots.txt")
        self.assertEqual(failure["page"], "example.com/private")
        self.assertNotIn("hidden", raw)
        self.assertNotIn("https://example.com/private", raw)
        self.assertTrue(any(event["event"] == "no_articles_discovered" for event in events))

    def test_exception_does_not_log_raw_details_or_stop_other_sources(self):
        status, events, raw = self.run_batch([
            RuntimeError("sensitive database credential"), IngestionSummary("1"),
        ])
        self.assertEqual(status, 1)
        self.assertNotIn("sensitive database credential", raw)
        self.assertTrue(any(event["event"] == "crawl_failed" for event in events))

    def test_messages_redact_secrets_and_embedded_urls(self):
        with patch.dict(os.environ, {"DATABASE_URL": "postgresql://secret", "OPENAI_API_KEY": "test-key"}):
            result = run_daily.safe_message(
                "test-key postgresql://secret Failed https://example.com/?token=hidden HTTP 403"
            )
        self.assertNotIn("test-key", result)
        self.assertNotIn("postgresql://secret", result)
        self.assertNotIn("hidden", result)
        self.assertIn("HTTP 403", result)

    def test_run_errors_are_reported_as_failure(self):
        status, events, _ = self.run_batch([IngestionSummary("0", run_errors=["Outcome write failed"])])
        self.assertEqual(status, 1)
        completed = next(event for event in events if event["event"] == "crawl_completed")
        self.assertEqual(completed["run_errors"], ["Outcome write failed"])
        self.assertFalse(any(event["event"] == "no_articles_discovered" for event in events))


if __name__ == "__main__":
    unittest.main()
