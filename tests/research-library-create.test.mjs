import assert from "node:assert/strict";
import test from "node:test";
import {
  displayUrl,
  formatFileSize,
  linkSource,
  newIncidentRow,
  newPatternRow,
  parseSourceUrl,
  pdfProblem,
} from "../lib/research-library/create.ts";

const now = new Date("2026-10-20T12:00:00Z");

test("reads pasted links, adding https when it's missing", () => {
  assert.equal(
    parseSourceUrl("ncmec.org/resources/trends")?.toString(),
    "https://ncmec.org/resources/trends",
  );
  assert.equal(parseSourceUrl(" http://example.org ")?.hostname, "example.org");
  assert.equal(parseSourceUrl("not a link"), null);
  assert.equal(parseSourceUrl("localhost"), null);
  assert.equal(parseSourceUrl("ftp://example.org/file"), null);
  assert.equal(parseSourceUrl("javascript:alert(1)"), null);
  assert.equal(
    displayUrl(
      new URL("https://www.ncmec.org/resources/sextortion-trends-2026/"),
    ),
    "ncmec.org/resources/sextortion-trends-2026",
  );
  assert.equal(
    linkSource("1", new URL("https://www.ncmec.org/x")).domain,
    "ncmec.org",
  );
});

test("accepts PDFs up to 25 MB", () => {
  assert.equal(
    pdfProblem({ name: "a.pdf", type: "application/pdf", size: 1000 }),
    null,
  );
  assert.equal(pdfProblem({ name: "b.PDF", type: "", size: 1000 }), null);
  assert.equal(
    pdfProblem({ name: "c.docx", type: "application/msword", size: 1000 }),
    "c.docx isn't a PDF.",
  );
  assert.equal(
    pdfProblem({
      name: "d.pdf",
      type: "application/pdf",
      size: 26 * 1024 * 1024,
    }),
    "d.pdf is over 25 MB.",
  );
  assert.equal(formatFileSize(2.1 * 1024 * 1024), "2.1 MB");
  assert.equal(formatFileSize(25 * 1024 * 1024), "25 MB");
  assert.equal(formatFileSize(640 * 1024), "640 KB");
});

const incident = (id, sourceId, exploitation) => ({
  id,
  kind: "incident",
  facets: {
    topics: { exploitation, platforms: ["Discord"], populations: ["teens"] },
    platforms: [],
    source: { id: sourceId, name: sourceId },
  },
});

test("builds a new pattern from the picked incidents", () => {
  const row = newPatternRow(
    {
      id: "p",
      title: "Crypto demands",
      description: "Offenders ask for crypto.",
      incidents: [
        incident("a", "s1", ["financial sextortion"]),
        incident("b", "s2", ["financial sextortion"]),
      ],
    },
    now,
  );
  assert.equal(row.kind, "pattern");
  assert.equal(row.meta, "20 Oct · Offenders ask for crypto.");
  assert.deepEqual(row.detail, {
    primary: "2 incidents",
    secondary: "2 sources",
  });
  assert.equal(row.date, "Today");
  assert.deepEqual(row.facets.topics.exploitation, ["financial sextortion"]);
  assert.deepEqual(row.facets.platforms, ["Discord"]);
  assert.equal(row.facets.evidence, "Needs corroboration");
});

test("builds a new incident from its sources", () => {
  const row = newIncidentRow(
    {
      id: "i",
      title: "NCMEC report",
      sources: [
        linkSource("1", new URL("https://www.ncmec.org/x")),
        { kind: "pdf", id: "2", name: "case.pdf", size: 100 },
      ],
    },
    now,
  );
  assert.equal(row.detail.primary, "ncmec.org");
  assert.deepEqual(row.tag, { label: "2 sources", tone: "neutral" });
  assert.equal(row.date, "20 Oct");
  assert.equal(row.href, undefined);
});
