import assert from "node:assert/strict";
import test from "node:test";
import {
  describeNoResults,
  emptyFilters,
  filterChips,
  matchesFilters,
  mostLimitingCategory,
  parseFilters,
  topicKey,
  writeFilterParams,
} from "../lib/research-library/filters.ts";
import {
  buildLocationTree,
  locationPath,
} from "../lib/research-library/locations.ts";

const now = new Date("2026-10-20T12:00:00Z");

const harris = locationPath({
  itemId: "a",
  countryCode: "US",
  stateCode: "TX",
  countyName: "Harris County",
  city: "Houston",
  regions: ["South"],
  rawCountry: null,
});
const canada = locationPath({
  itemId: "b",
  countryCode: null,
  stateCode: null,
  countyName: null,
  city: null,
  regions: [],
  rawCountry: "Canada",
});

const row = (id, facets) => ({
  id,
  kind: "incident",
  title: id,
  meta: "",
  detail: { primary: "", secondary: "" },
  tag: { label: "", tone: "neutral" },
  date: "",
  sortDate: null,
  isNew: false,
  saved: false,
  archived: false,
  archivedAt: null,
  facets: {
    topics: { exploitation: [], platforms: [], populations: [] },
    platforms: [],
    priority: null,
    evidence: null,
    source: null,
    locations: [],
    dates: {},
    ...facets,
  },
});

const texasSextortion = row("texas", {
  topics: {
    exploitation: ["financial sextortion"],
    platforms: ["Discord"],
    populations: [],
  },
  locations: [harris],
  source: { id: "s1", name: "NCMEC" },
  dates: { published: "2026-10-18", incident: "2026-10-18" },
});
const canadaGrooming = row("canada", {
  topics: {
    exploitation: ["online grooming"],
    platforms: ["Roblox"],
    populations: [],
  },
  locations: [canada],
  source: { id: "s2", name: "Reuters" },
  dates: { published: "2026-08-01", incident: "2026-08-01" },
});
const rows = [texasSextortion, canadaGrooming];
const matching = filters =>
  rows.filter(r => matchesFilters(r, filters, "incidents", now)).map(r => r.id);

test("builds US location paths through census region, state, county and city", () => {
  assert.deepEqual(
    harris.map(node => node.label),
    ["United States", "South", "Texas", "Harris County", "Houston"],
  );
  assert.deepEqual(canada, [
    { key: "country|Canada", label: "Canada", level: "country" },
  ]);
  const tree = buildLocationTree([harris, canada]);
  assert.deepEqual(tree.get("US").children, ["US|South"]);
  assert.deepEqual(tree.get("US|TX").children, ["US|TX|Harris County"]);
});

test("a location key matches everything below it", () => {
  assert.deepEqual(matching({ ...emptyFilters(), locations: ["US|South"] }), [
    "texas",
  ]);
  assert.deepEqual(
    matching({
      ...emptyFilters(),
      locations: ["US|TX|Harris County", "country|Canada"],
    }),
    ["texas", "canada"],
  );
});

test("topics are OR within a group and AND across groups", () => {
  const topics = [
    topicKey("exploitation", "financial sextortion"),
    topicKey("exploitation", "online grooming"),
  ];
  assert.deepEqual(matching({ ...emptyFilters(), topics }), [
    "texas",
    "canada",
  ]);
  assert.deepEqual(
    matching({
      ...emptyFilters(),
      topics: [...topics, topicKey("platforms", "Roblox")],
    }),
    ["canada"],
  );
});

test("date ranges use the chosen date field", () => {
  const last30 = { field: "incident", range: "30d" };
  assert.deepEqual(matching({ ...emptyFilters(), date: last30 }), ["texas"]);
  assert.deepEqual(
    matching({ ...emptyFilters(), date: { field: "edited", range: "year" } }),
    [],
  );
  assert.deepEqual(
    matching({
      ...emptyFilters(),
      date: {
        field: "published",
        range: "custom",
        from: "2026-07-01",
        to: "2026-08-31",
      },
    }),
    ["canada"],
  );
});

test("finds the filter most to blame for an empty result", () => {
  const filters = {
    ...emptyFilters(),
    topics: [topicKey("exploitation", "financial sextortion")],
    locations: ["country|Canada"],
  };
  assert.deepEqual(matching(filters), []);
  // Removing either filter brings back one row; the later category wins ties.
  assert.equal(
    mostLimitingCategory(rows, filters, "incidents", now),
    "location",
  );
});

test("labels chips and explains empty results", () => {
  const labels = {
    locations: new Map([["US|TX|Harris County", "Harris County"]]),
    sources: new Map([["s1", "NCMEC"]]),
  };
  const filters = {
    ...emptyFilters(),
    topics: [topicKey("exploitation", "sextortion")],
    date: { field: "incident", range: "30d" },
    locations: ["US|TX|Harris County"],
    sources: ["s1", "s2"],
  };
  assert.deepEqual(filterChips(filters, "incidents", labels), [
    { category: "topic", label: "Topic", value: "Sextortion" },
    { category: "date", label: "Date of incident", value: "Last 30 days" },
    { category: "location", label: "Location", value: "Harris County" },
    { category: "source", label: "Source", value: "NCMEC +1" },
  ]);
  assert.equal(
    describeNoResults(filters, "patterns", labels),
    "Harris County has no patterns about sextortion in the last 30 days.",
  );
  assert.equal(
    describeNoResults(
      { ...emptyFilters(), priorities: ["High"] },
      "patterns",
      labels,
    ),
    "Try removing a filter, or clear them all.",
  );
});

test("round-trips filters through URL params and drops other views' filters", () => {
  const filters = {
    ...emptyFilters(),
    topics: [topicKey("exploitation", "financial sextortion")],
    date: {
      field: "published",
      range: "custom",
      from: "2026-10-01",
      to: "2026-10-31",
    },
    locations: ["US|TX"],
    sources: ["s1"],
  };
  const params = writeFilterParams(
    new URLSearchParams("view=incidents&q=x"),
    filters,
  );
  assert.equal(params.get("view"), "incidents");
  const parsed = parseFilters(
    Object.fromEntries(
      [...new Set(params.keys())].map(key => [key, params.getAll(key)]),
    ),
    "incidents",
  );
  assert.deepEqual(parsed, filters);
  // Patterns have no location or source filters, nor a "published" date.
  const asPatterns = parseFilters(
    {
      location: "US|TX",
      source: "s1",
      date: "published:30d",
      priority: "High",
    },
    "patterns",
  );
  assert.deepEqual(asPatterns, { ...emptyFilters(), priorities: ["High"] });
});
