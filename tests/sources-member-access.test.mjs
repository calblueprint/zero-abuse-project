import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const directory = "app/(authenticated)/(approved)/admin/sources/";

function loader(overrides = {}) {
  const cache = new Map();
  function load(filename) {
    const absolute = path.resolve(root, filename);
    if (cache.has(absolute)) return cache.get(absolute);
    const exports = {};
    cache.set(absolute, exports);
    const code = ts.transpileModule(readFileSync(absolute, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
    runInNewContext(code, {
      exports,
      URL,
      URLSearchParams,
      require: name => {
        if (Object.hasOwn(overrides, name)) return overrides[name];
        if (name === "server-only") return {};
        if (name.endsWith(".svg"))
          return { src: "/icon.svg", width: 16, height: 16 };
        if (name.startsWith("@/") || name.startsWith(".")) {
          const base = name.startsWith("@/")
            ? path.join(root, name.slice(2))
            : path.resolve(path.dirname(absolute), name);
          return load([base, `${base}.ts`, `${base}.tsx`].find(existsSync));
        }
        return require(name);
      },
    });
    return exports;
  }
  return load;
}

const sourceId = "aa000047-2001-4000-8000-000000000001";
const rows = [true, false].map((isActive, index) => ({
  sourceId: index ? "aa000047-2001-4000-8000-000000000002" : sourceId,
  name: index ? "Paused example" : "Active example",
  tier: index ? "2" : "1",
  type: "News",
  baseUrl: "https://example.com",
  isActive,
  lastCrawledAt: null,
  addedAt: null,
  addedByName: null,
  usageCount: index ? 0 : 2,
}));

function uiLoader(query = "") {
  return loader({
    "next/navigation": { useSearchParams: () => new URLSearchParams(query) },
    "next/image": ({ src, ...props }) =>
      React.createElement("img", { ...props, src: src.src ?? src }),
    "@/components/AppShell": {
      __esModule: true,
      default: ({ children }) => children,
      Card: "main",
    },
    "./actions": {},
  });
}

for (const isAdmin of [true, false]) {
  test(`${isAdmin ? "admin" : "member"} Sources controls and empty state`, () => {
    const { default: View } = uiLoader()(directory + "SourcesView.tsx");
    for (const sources of [rows, []]) {
      const html = renderToStaticMarkup(
        React.createElement(View, {
          sources,
          isAdmin,
          now: "2026-12-05T12:00:00Z",
        }),
      );
      assert.equal(html.includes("Add source"), isAdmin);
      assert.match(html, /Filters/);
      assert.match(html, /Sort/);
      assert.match(html, /Source status/);
      if (sources.length) {
        assert.equal(html.includes("Actions for Active example"), isAdmin);
        assert.equal(html.includes("Actions for Paused example"), isAdmin);
        assert.equal(html.includes("Pause crawling"), isAdmin);
        assert.equal(html.includes("Resume crawling"), isAdmin);
        assert.equal(html.includes("View incidents"), isAdmin);
        assert.equal(html.includes("Edit source"), isAdmin);
        assert.equal(html.includes("Crawl now"), isAdmin);
        assert.equal(html.includes("Remove source"), isAdmin);
        assert.match(html, /2 incidents/);
        assert.match(html, /High/);
        assert.match(html, /Medium/);
        assert.match(html, /example.com/);
      }
    }
  });
}

test("member search, filters, tabs and sort retain URL-driven results", () => {
  for (const query of [
    "q=Active",
    "tier=1&type=News",
    "tab=crawl-health",
    "sort=tier&tier=1",
  ]) {
    const { default: View } = uiLoader(query)(directory + "SourcesView.tsx");
    const html = renderToStaticMarkup(
      React.createElement(View, {
        sources: rows,
        isAdmin: false,
        now: "2026-12-05T12:00:00Z",
      }),
    );
    assert.match(html, /Active example/);
    assert.doesNotMatch(html, /Paused example/);
    assert.doesNotMatch(html, /Add source|Pause crawling|Resume crawling/);
  }
});

test("Sources filters render category chips and the Figma panel without a submit footer", () => {
  const { default: View } = uiLoader("status=delayed&status=failing&type=News")(
    directory + "SourcesView.tsx",
  );
  const html = renderToStaticMarkup(
    React.createElement(View, {
      sources: rows,
      isAdmin: false,
      now: "2026-12-05T12:00:00Z",
    }),
  );
  assert.match(html, /Status:.*Delayed, Failing/);
  assert.match(html, /Type:.*News/);
  assert.match(html, /Remove Status filter/);
  assert.match(html, /Credibility/);
  assert.doesNotMatch(html, /Show [0-9]+ results/);
});

function accessFor({
  isAdmin = false,
  approvalStatus = "approved",
  authenticated = true,
} = {}) {
  const redirect = destination => {
    throw new Error(`redirect:${destination}`);
  };
  return loader({
    react: { ...React, cache: fn => fn },
    "next/navigation": { redirect },
    "@/actions/supabase/server": {
      createSupabaseServerClient: async () => ({
        auth: {
          getClaims: async () => ({
            data: authenticated
              ? { claims: { sub: sourceId, email: "member@example.com" } }
              : null,
            error: null,
          }),
        },
      }),
    },
    "@/db/schema": {
      users: {},
      approvalStatuses: ["approved", "pending", "rejected"],
    },
    "@/db": {
      db: {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [
                {
                  userId: sourceId,
                  firstName: "Test",
                  lastName: "User",
                  onboardingComplete: true,
                  isAdmin,
                  approvalStatus,
                },
              ],
            }),
          }),
        }),
      },
    },
  })("lib/auth/access.ts");
}

for (const state of [
  { isAdmin: true },
  { isAdmin: false, redirect: "/" },
  { approvalStatus: "pending", redirect: "/waiting-for-approval" },
  { approvalStatus: "rejected", redirect: "/access-rejected" },
  { authenticated: false, redirect: "/login" },
]) {
  test(`Sources page access ${JSON.stringify(state)}`, async () => {
    let queried = false;
    const { default: Page } = loader({
      "@/lib/auth/access": accessFor(state),
      "@/db/queries/sources": {
        getSources: async () => {
          queried = true;
          return [];
        },
      },
      "./SourcesView": () => null,
      "@/db/schema": {
        sources: { lastCrawlSucceeded: { name: "last_crawl_succeeded" } },
        accidents: {},
        users: {},
      },
      "@/db": {
        db: {
          select: () => {
            queried = true;
            return {
              from: () => ({
                leftJoin: () => ({ orderBy: async () => [] }),
                groupBy: async () => [],
              }),
            };
          },
        },
      },
    })(directory + "page.tsx");
    if (state.redirect) {
      await assert.rejects(Page(), { message: `redirect:${state.redirect}` });
      assert.equal(queried, false);
    } else {
      const page = await Page();
      assert.equal(page.props.isAdmin, state.isAdmin);
      assert.equal(queried, true);
    }
  });
}

test("Sources page maps grouped item counts to each source", async () => {
  const secondId = "aa000047-2001-4000-8000-000000000002";
  let query = 0;
  const { default: Page } = loader({
    "@/lib/auth/access": accessFor({ isAdmin: true }),

    "./SourcesView": () => null,
    "@/db/schema": {
      sources: { lastCrawlSucceeded: { name: "last_crawl_succeeded" } },
      accidents: {},
      users: {},
    },
    "@/db": {
      db: {
        select: () => {
          query += 1;
          return {
            from: () => ({
              leftJoin: () => ({
                orderBy: async () => [
                  {
                    sourceId,
                    name: "Used source",
                    usageCount: 3,
                    addedAt: null,
                    lastCrawledAt: null,
                  },
                  {
                    sourceId: secondId,
                    name: "Unused source",
                    usageCount: 0,
                    addedAt: null,
                    lastCrawledAt: null,
                  },
                ],
              }),
              groupBy: async () => [{ sourceId, total: 3 }],
            }),
          };
        },
      },
    },
  })(directory + "page.tsx");
  const page = await Page();
  assert.equal(query, 1);
  assert.deepEqual(
    Array.from(page.props.sources, source => source.usageCount),
    [3, 0],
  );
});

test("direct member mutations are rejected before database access", async () => {
  const actions = loader({
    "@/lib/auth/access": accessFor(),
    "@/db/schema": { sources: {} },
    "@/db": {
      db: new Proxy(
        {},
        { get: () => assert.fail("Unauthorized database access") },
      ),
    },
    "next/cache": {
      revalidatePath: () => assert.fail("Unauthorized revalidation"),
    },
  })(directory + "actions.ts");
  for (const attempt of [
    () => actions.addSource({}, new FormData()),
    () => actions.updateSource(sourceId, {}, new FormData()),
    () => actions.deactivateSource(sourceId),
    () => actions.reactivateSource(sourceId),
  ])
    await assert.rejects(attempt(), { message: "redirect:/" });
});
