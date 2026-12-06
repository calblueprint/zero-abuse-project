import assert from "node:assert/strict";
import test from "node:test";
import {
  formatRelativeDate,
  formatShortDate,
  sourceDomain,
  toIncidentRow,
  toPatternRow,
} from "../lib/research-library/rows.ts";

const now = new Date("2026-10-20T12:00:00Z");

const pattern = {
  id: "financial-sextortion",
  title: "Financial sextortion and cryptocurrency payments",
  description: "Payment demands against adolescent boys rose.",
  surfacedAt: "2026-10-18",
  supportingItemCount: 7,
  sourceCount: 1,
  priority: "High",
  reviewStatus: "Needs review",
  review: "Awaiting review",
  evidence: "Corroborated",
  topic: "Sextortion",
  platforms: ["Social media"],
  populations: ["Teen boys"],
  saved: true,
  archived: false,
};

const item = {
  itemId: "11111111-1111-4111-8111-111111111111",
  sourceId: "source",
  sourceName: "NCMEC",
  sourceUrl: "https://www.ncmec.org/report",
  publishedAt: "2026-10-18T09:00:00Z",
  updatedAt: "2026-10-18T09:00:00Z",
  title: "NCMEC reports rise in financial sextortion of boys",
  tldr: null,
  exploitationType: null,
  platform: null,
  technology: null,
  affectedPopulation: null,
  offenderTactic: null,
  geography: "Harris County, Texas",
  intelType: '["Event"]',
  zapRelevance: null,
};

test("formats dates like the design", () => {
  assert.equal(formatShortDate("2026-10-18"), "18 Oct");
  assert.equal(formatShortDate(null), null);
  assert.equal(formatRelativeDate("2026-10-20T08:00:00Z", now), "Today");
  assert.equal(formatRelativeDate("2026-10-19T08:00:00Z", now), "1 day ago");
  assert.equal(formatRelativeDate("2026-10-18", now), "2 days ago");
  assert.equal(formatRelativeDate("2026-10-12", now), "1 week ago");
  assert.equal(formatRelativeDate("2026-08-01", now), "1 Aug");
  assert.equal(formatRelativeDate("not a date", now), "—");
});

test("reduces source URLs to a domain", () => {
  assert.equal(sourceDomain("https://www.ncmec.org/x", "NCMEC"), "ncmec.org");
  assert.equal(sourceDomain("not a url", "NCMEC"), "NCMEC");
});

test("maps a pattern to a row", () => {
  const row = toPatternRow(pattern, now);
  assert.equal(
    row.meta,
    "18 Oct · Payment demands against adolescent boys rose.",
  );
  assert.deepEqual(row.detail, {
    primary: "7 incidents",
    secondary: "1 source",
  });
  assert.deepEqual(row.tag, { label: "High", tone: "high" });
  assert.equal(row.date, "2 days ago");
  assert.equal(row.isNew, true);
  assert.equal(row.saved, true);
  assert.equal(row.href, undefined);
  assert.equal(toPatternRow({ ...pattern, archived: true }, now).isNew, false);
});

test("maps an intelligence item to an incident row", () => {
  const row = toIncidentRow(item, now);
  assert.equal(row.meta, "Event · Harris County, Texas");
  assert.equal(row.href, `/accidents/${item.itemId}`);
  assert.equal(row.detail.primary, "ncmec.org");
  assert.equal(row.date, "18 Oct");
  assert.equal(row.isNew, true);
  const old = toIncidentRow(
    { ...item, title: null, publishedAt: null, updatedAt: "2026-09-01" },
    now,
  );
  assert.equal(old.title, "Untitled incident");
  assert.equal(old.date, "No date");
  assert.equal(old.isNew, false);
  assert.equal(
    toIncidentRow({ ...item, intelType: "safety update" }, now).meta,
    "Safety update · Harris County, Texas",
  );
});

test("matches searches and highlights the match", async () => {
  const { matchesSearch, splitMatch } =
    await import("../lib/research-library/rows.ts");
  const row = toIncidentRow(item, now);
  assert.equal(matchesSearch(row, "  NCMEC "), true);
  assert.equal(matchesSearch(row, "harris"), true);
  assert.equal(matchesSearch(row, "crypto"), false);
  assert.equal(matchesSearch(row, ""), true);
  assert.deepEqual(splitMatch("Gift card and cryptocurrency", "CRYPTO"), [
    "Gift card and ",
    "crypto",
    "currency",
  ]);
  assert.deepEqual(splitMatch("No match", "zzz"), ["No match", "", ""]);
});
