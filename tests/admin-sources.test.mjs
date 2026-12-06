import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);

function load(relativePath, modules = {}) {
  const exports = {};
  const code = ts.transpileModule(
    readFileSync(new URL(relativePath, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  runInNewContext(code, {
    exports,
    require: name =>
      Object.hasOwn(modules, name) ? modules[name] : require(name),
    URL,
    URLSearchParams,
  });
  return exports;
}

for (const isActive of [true, false]) {
  test(`existing ${isActive ? "active" : "inactive"} source is matched before insertion`, async t => {
    const source = {
      sourceId: "aa000047-2001-4000-8000-000000000001",
      name: "Existing source",
      isActive,
    };
    const insert = t.mock.fn(() => {
      throw new Error("An existing source must not reach insertion");
    });
    const db = {
      insert,
      select: () => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({ limit: async () => [source] }),
          }),
        }),
      }),
    };
    const { addSource } = load(
      "../app/(authenticated)/(approved)/admin/sources/actions.ts",
      {
        "@/db": { db },
        "@/db/schema": { sources: {} },
        "@/db/source-url": load("../db/source-url.ts"),
        "@/lib/auth/access": {
          requireAdmin: async () => ({ userId: source.sourceId }),
        },
        "@/lib/validation/uuid": load("../lib/validation/uuid.ts"),
        "./validation": load(
          "../app/(authenticated)/(approved)/admin/sources/validation.ts",
        ),
        "next/cache": {
          revalidatePath: () => assert.fail("Unexpected revalidation"),
        },
        "next/navigation": {
          redirect: () => assert.fail("Unexpected redirect"),
        },
      },
    );
    const form = new FormData();
    for (const [key, value] of Object.entries({
      name: "Duplicate source",
      tier: "1",
      type: "News",
      url: "example.com/",
    }))
      form.set(key, value);

    const result = await addSource({}, form);
    assert.equal(insert.mock.callCount(), 0);
    if (isActive) {
      assert.match(result.errors.url, /already exists/);
    } else {
      assert.equal(result.inactiveMatch.sourceId, source.sourceId);
    }
  });
}

const validation = load(
  "../app/(authenticated)/(approved)/admin/sources/validation.ts",
);
const sourceView = load(
  "../app/(authenticated)/(approved)/admin/sources/view.ts",
  {
    "./validation": validation,
    "@/lib/validation/search-params": load(
      "../lib/validation/search-params.ts",
    ),
  },
);

test("credibility labels preserve numeric form values and reject unknown levels", () => {
  for (const [tier, label] of [
    ["1", "High"],
    ["2", "Medium"],
    ["3", "Low"],
  ]) {
    assert.equal(validation.getCredibilityLabel(tier), label);
    const form = new FormData();
    for (const [key, value] of Object.entries({
      name: "Example",
      tier,
      type: "News",
      url: "example.com",
    }))
      form.set(key, value);
    const result = validation.parseSourceFormData(form);
    assert.equal(result.success, true);
    assert.equal(result.data.tier, tier);
  }
  for (const tier of [null, "", "4", "Low", "toString"]) {
    assert.equal(validation.getCredibilityLabel(tier), null);
    const form = new FormData();
    if (tier !== null) form.set("tier", tier);
    assert.ok(validation.parseSourceFormData(form).errors.tier);
  }
});

test("credibility filtering and sorting retain original tier parameters", () => {
  const rows = ["3", null, "2", "unknown", "1"].map((tier, index) => ({
    sourceId: String(index),
    name: String(index),
    tier,
    type: "News",
    baseUrl: null,
    isActive: true,
    lastCrawledAt: null,
    addedAt: null,
  }));
  const view = sourceView.parseSourceView({ sort: "tier" });
  assert.deepEqual(
    Array.from(sourceView.applySourceView(rows, view, 0).rows, row => row.tier),
    ["1", "2", "3", null, "unknown"],
  );
  const filtered = sourceView.parseSourceView({
    sort: "tier",
    tier: ["1", "3"],
  });
  assert.equal(sourceView.toQueryString(filtered), "?sort=tier&tier=1&tier=3");
  assert.deepEqual(
    Array.from(
      sourceView.applySourceView(rows, filtered, 0).rows,
      row => row.tier,
    ),
    ["1", "3"],
  );
});

for (const tier of ["1", "2", "3"]) {
  test(`adding a source persists tier ${tier}`, async () => {
    let inserted;
    const { addSource } = load(
      "../app/(authenticated)/(approved)/admin/sources/actions.ts",
      {
        "@/db": {
          db: {
            select: () => ({
              from: () => ({
                where: () => ({ orderBy: () => ({ limit: async () => [] }) }),
              }),
            }),
            insert: () => ({
              values: value => {
                inserted = value;
                return {
                  onConflictDoNothing: () => ({
                    returning: async () => [{ sourceId: "new-source" }],
                  }),
                };
              },
            }),
          },
        },
        "@/db/schema": { sources: {} },
        "@/db/source-url": load("../db/source-url.ts"),
        "@/lib/auth/access": {
          requireAdmin: async () => ({ userId: "admin" }),
        },
        "@/lib/validation/uuid": load("../lib/validation/uuid.ts"),
        "./validation": validation,
        "next/cache": { revalidatePath: () => {} },
      },
    );
    const form = new FormData();
    for (const [key, value] of Object.entries({
      name: "Example",
      tier,
      type: "News",
      url: "example.com",
    }))
      form.set(key, value);
    assert.equal((await addSource({}, form)).status, "added");
    assert.equal(inserted.tier, tier);
  });
}

test("editing a source updates its fields without changing crawl or attribution fields", async () => {
  let updated;
  const { updateSource } = load(
    "../app/(authenticated)/(approved)/admin/sources/actions.ts",
    {
      "@/db": {
        db: {
          select: () => ({
            from: () => ({ where: () => ({ limit: async () => [] }) }),
          }),
          update: () => ({
            set: values => {
              updated = values;
              return {
                where: () => ({
                  returning: async () => [{ sourceId: "saved" }],
                }),
              };
            },
          }),
        },
      },
      "@/db/schema": { sources: {} },
      "@/db/source-url": load("../db/source-url.ts"),
      "@/lib/auth/access": { requireAdmin: async () => ({ userId: "admin" }) },
      "@/lib/validation/uuid": load("../lib/validation/uuid.ts"),
      "./validation": validation,
      "next/cache": { revalidatePath: () => {} },
    },
  );
  const form = new FormData();
  for (const [key, value] of Object.entries({
    name: "Updated source",
    tier: "2",
    type: "Research",
    url: "https://example.org",
  }))
    form.set(key, value);

  const result = await updateSource(
    "aa000047-2001-4000-8000-000000000001",
    {},
    form,
  );
  assert.equal(result.status, "updated");
  assert.equal(updated.name, "Updated source");
  assert.equal(updated.tier, "2");
  assert.equal(updated.type, "Research");
  assert.equal(updated.baseUrl, "https://example.org");
  assert.deepEqual(Object.keys(updated).sort(), [
    "baseUrl",
    "name",
    "tier",
    "type",
  ]);
});

test("Sources pagination follows actual filtered results and clamps invalid pages", () => {
  const rows = Array.from({ length: 14 }, (_, index) => ({
    sourceId: String(index),
    name: `Source ${String(index).padStart(2, "0")}`,
    tier: "1",
    type: "News",
    baseUrl: null,
    isActive: index !== 13,
    lastCrawlSucceeded: true,
    lastCrawledAt: index < 3 ? "2026-12-01T00:00:00Z" : "2026-12-05T00:00:00Z",
    addedAt: null,
  }));
  const view = sourceView.parseSourceView({ page: "2" });
  const result = sourceView.applySourceView(
    rows,
    view,
    Date.parse("2026-12-05T12:00:00Z"),
  );
  assert.equal(result.total, 14);
  assert.equal(result.page, 2);
  assert.equal(result.rows.length, 5);
  assert.equal(sourceView.toQueryString(view), "?page=2");
  const clamped = sourceView.applySourceView(
    rows,
    { ...view, page: 99 },
    Date.parse("2026-12-05T12:00:00Z"),
  );
  assert.equal(clamped.page, 2);
  const paused = sourceView.applySourceView(
    rows,
    { ...view, tab: "paused" },
    Date.parse("2026-12-05T12:00:00Z"),
  );
  assert.equal(paused.total, 1);
  assert.equal(paused.page, 1);
  assert.equal(paused.rows[0].isActive, false);
  const check = sourceView.applySourceView(
    rows,
    { ...view, tab: "crawl-health", page: 1 },
    Date.parse("2026-12-05T12:00:00Z"),
  );
  assert.equal(check.total, 3);
  assert.ok(check.rows.every(row => row.isActive));
  const filtered = sourceView.applySourceView(
    rows,
    { ...view, statuses: ["delayed"], page: 1 },
    Date.parse("2026-12-05T12:00:00Z"),
  );
  assert.equal(filtered.total, 3);
});

test("crawl status presentation uses verified outcomes and honest fallbacks", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  const source = { isActive: true, lastCrawledAt: "2026-12-05T11:00:00Z" };
  assert.deepEqual(
    { ...sourceView.getCrawlHealth(source, now) },
    { status: "unknown", label: "Crawl outcome unavailable" },
  );
  assert.deepEqual(
    {
      ...sourceView.getCrawlHealth(
        {
          ...source,
          lastCrawlSucceeded: true,
          lastCrawledAt: "2026-12-03T11:00:00Z",
        },
        now,
      ),
    },
    { status: "delayed", label: "Delayed 2 days" },
  );
  for (const status of ["healthy", "delayed", "failing"]) {
    const health = sourceView.getCrawlHealth(
      { ...source, crawlOutcome: status },
      now,
    );
    assert.equal(health.status, status);
    assert.equal(health.label, status[0].toUpperCase() + status.slice(1));
  }
  assert.equal(
    sourceView.getCrawlHealth(
      { ...source, isActive: false, crawlOutcome: "healthy" },
      now,
    ).status,
    "paused",
  );
  const view = sourceView.parseSourceView({ status: "failing" });
  assert.equal(sourceView.toQueryString(view), "?status=failing");
  assert.equal(
    sourceView.applySourceView(
      [
        {
          ...source,
          sourceId: "one",
          name: "One",
          tier: "1",
          type: "News",
          baseUrl: null,
          addedAt: null,
        },
      ],
      view,
      now,
    ).total,
    0,
  );
});
