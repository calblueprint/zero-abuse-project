import unittest

from scripts.ingestion.dedup import clean_url, content_hash, url_key


class CleanUrlTests(unittest.TestCase):
    def test_tracking_parameters_fragments_and_trailing_slashes_are_removed(self):
        self.assertEqual(
            clean_url(
                "https://Example.com:443/news/story/?utm_source=x&fbclid=y&id=7#comments"
            ),
            "https://example.com/news/story?id=7",
        )

    def test_trackers_from_courlan_and_the_local_list_are_both_removed(self):
        self.assertEqual(
            clean_url(
                "https://example.com/a?gclid=1&mc_cid=2&ref=3&at_medium=4"
                "&smid=5&cmpid=6&hsa_acc=7&_hsenc=8&id=9"
            ),
            "https://example.com/a?id=9",
        )

    def test_unlisted_parameters_that_identify_articles_are_kept(self):
        # courlan's strict mode would drop these and merge distinct articles.
        self.assertEqual(
            clean_url("https://example.com/news?story=55"),
            "https://example.com/news?story=55",
        )
        self.assertNotEqual(
            url_key("https://example.com/news?story=55"),
            url_key("https://example.com/news?story=56"),
        )

    def test_meaningful_query_parameters_are_kept_in_a_stable_order(self):
        self.assertEqual(
            clean_url("https://example.com/article?page=2&id=7"),
            clean_url("https://example.com/article?id=7&page=2"),
        )
        self.assertNotEqual(
            url_key("https://example.com/article?id=7"),
            url_key("https://example.com/article?id=8"),
        )

    def test_root_path_is_preserved(self):
        self.assertEqual(clean_url("https://example.com"), "https://example.com/")

    def test_url_key_ignores_scheme_and_www(self):
        self.assertEqual(
            url_key("http://www.example.com/news/a/"),
            url_key("https://example.com/news/a"),
        )
        self.assertEqual(url_key("https://example.com/"), "example.com")

    def test_different_paths_stay_distinct(self):
        self.assertNotEqual(
            url_key("https://example.com/a"), url_key("https://example.com/b")
        )

    def test_invalid_urls_are_rejected(self):
        for url in ["", "ftp://example.com/a", "/relative"]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                clean_url(url)


class ContentHashTests(unittest.TestCase):
    def test_whitespace_case_and_unicode_presentation_are_ignored(self):
        self.assertEqual(
            content_hash("Officials  announced\n\ncharges."),
            content_hash("officials announced CHARGES."),
        )
        # NFKC: a full-width digit and an ASCII digit hash the same.
        self.assertEqual(content_hash("Case １"), content_hash("Case 1"))

    def test_wording_changes_change_the_hash(self):
        self.assertNotEqual(
            content_hash("He was arrested."), content_hash("He was convicted.")
        )

    def test_hash_is_sha256_hex(self):
        self.assertRegex(content_hash("text"), r"^[0-9a-f]{64}$")


if __name__ == "__main__":
    unittest.main()
