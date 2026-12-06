"use server";

import type { PatternPriority } from "@/lib/library/pattern-filters";
import { revalidatePath } from "next/cache";
import { and, asc, count, desc, eq, ilike, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { notArchived } from "@/db/queries/patterns";
import { recordRecentlyAccessed } from "@/db/queries/recently-accessed";
import { accidents, itemSources, patterns, sources } from "@/db/schema";
import { requireAdmin } from "@/lib/auth/access";
import { parseClassificationLabels } from "@/lib/library/format-intel-type";
import { linkTitle, normalizeSourceUrl } from "@/lib/library/source-links";
import INTELLIGENCE_TAXONOMY from "@/lib/library/taxonomy";
import { isUuid } from "@/lib/validation/uuid";

// The tracked site a link comes from, matched by host ("www." ignored).
async function siteForUrl(url: string, client: Pick<typeof db, "select"> = db) {
  const host = new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  const [site] = await client
    .select({ id: sources.sourceId })
    .from(sources)
    .where(
      sql`lower(regexp_replace(${sources.baseUrl}, '^https?://(www[.])?([^/:?#]+).*$', '\\2', 'i')) = ${host}`,
    )
    .orderBy(asc(sources.tier))
    .limit(1);
  return site?.id ?? null;
}

export type IncidentChanges = {
  title?: string;
  summary?: string;
  // A taxonomy label, e.g. "research finding".
  type?: string;
  // YYYY-MM-DD
  date?: string;
};

export type IncidentUpdateResult =
  { ok: true } | { ok: false; message: string };

// Saves only the fields someone changed in edit mode.
export async function updateIncident(
  itemId: string,
  changes: IncidentChanges,
): Promise<IncidentUpdateResult> {
  await requireAdmin();
  if (!isUuid(itemId) || !changes || typeof changes !== "object") {
    return { ok: false, message: "This incident no longer exists." };
  }

  const values: Partial<typeof accidents.$inferInsert> = {};
  if (changes.title !== undefined) {
    const title = String(changes.title).trim();
    if (!title) return { ok: false, message: "Give the incident a title." };
    if (title.length > 500) {
      return { ok: false, message: "Keep the title under 500 characters." };
    }
    values.title = title;
  }
  if (changes.summary !== undefined) {
    const summary = String(changes.summary).trim();
    if (!summary) return { ok: false, message: "Enter a summary." };
    if (summary.length > 10000) {
      return {
        ok: false,
        message: "Keep the summary under 10,000 characters.",
      };
    }
    values.tldr = summary;
  }
  if (changes.type !== undefined) {
    if (!INTELLIGENCE_TAXONOMY.intelTypes.includes(changes.type)) {
      return { ok: false, message: "Choose a type from the list." };
    }
    // Stored as a JSON list, like ingestion writes it. Edit mode shows the
    // first type, so only that one changes.
    const [current] = await db
      .select({ intelType: accidents.intelType })
      .from(accidents)
      .where(eq(accidents.itemId, itemId));
    const others = parseClassificationLabels(current?.intelType).slice(1);
    values.intelType = JSON.stringify([
      changes.type,
      ...others.filter(label => label !== changes.type),
    ]);
  }
  if (changes.date !== undefined) {
    const date = String(changes.date);
    const time = /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? Date.parse(`${date}T00:00:00Z`)
      : NaN;
    if (!Number.isFinite(time)) {
      return { ok: false, message: "Enter a valid date." };
    }
    values.publishedAt = new Date(time).toISOString();
  }
  if (!Object.keys(values).length) return { ok: true };

  try {
    const [updated] = await db
      .update(accidents)
      .set({ ...values, editedAt: new Date().toISOString() })
      .where(eq(accidents.itemId, itemId))
      .returning({ itemId: accidents.itemId });
    if (!updated) {
      return { ok: false, message: "This incident no longer exists." };
    }
  } catch (error) {
    console.error("Unable to update incident:", error);
    return { ok: false, message: "Couldn't save your changes. Try again." };
  }

  revalidateIncident(itemId);
  revalidatePath("/");
  return { ok: true };
}

export async function recordAccidentVisit(itemId: string): Promise<void> {
  if (!isUuid(itemId)) return;
  if (await recordRecentlyAccessed(itemId)) {
    revalidatePath("/");
  }
}

export type SourceRemovalResult = { ok: true } | { ok: false; message: string };

function revalidateIncident(itemId: string) {
  revalidatePath(`/accidents/${itemId}`);
  revalidatePath("/patterns/[patternId]", "page");
  revalidatePath("/library");
}

// An incident keeps at least one source. Removing its lead source hands that
// role to the most credible one left.
export async function removeIncidentSource(
  itemSourceId: string,
): Promise<SourceRemovalResult> {
  await requireAdmin();
  if (!isUuid(itemSourceId)) {
    return { ok: false, message: "This source no longer exists." };
  }

  try {
    const outcome = await db.transaction(async tx => {
      const [document] = await tx
        .select({ itemId: itemSources.itemId, url: itemSources.url })
        .from(itemSources)
        .where(eq(itemSources.id, itemSourceId))
        .for("update");
      if (!document) return "missing";

      // Locks the incident, so two removals can't both pass the count.
      const [incident] = await tx
        .select({ sourceUrl: accidents.sourceUrl })
        .from(accidents)
        .where(eq(accidents.itemId, document.itemId))
        .for("update");
      const [{ total }] = await tx
        .select({ total: count() })
        .from(itemSources)
        .where(eq(itemSources.itemId, document.itemId));
      if (!incident) return "missing";
      if (total <= 1) return "last";

      await tx.delete(itemSources).where(eq(itemSources.id, itemSourceId));

      const changes: Partial<typeof accidents.$inferInsert> = {
        editedAt: new Date().toISOString(),
      };
      if (incident.sourceUrl === document.url) {
        const [next] = await tx
          .select({ url: itemSources.url, sourceId: itemSources.sourceId })
          .from(itemSources)
          .leftJoin(sources, eq(itemSources.sourceId, sources.sourceId))
          .where(
            and(
              eq(itemSources.itemId, document.itemId),
              ne(itemSources.id, itemSourceId),
            ),
          )
          .orderBy(asc(sources.tier), asc(itemSources.addedAt))
          .limit(1);
        changes.sourceUrl = next.url;
        // source_id can't be empty: keep the old site if the new link's
        // site isn't one we track.
        const siteId = next.sourceId ?? (await siteForUrl(next.url, tx));
        if (siteId) changes.sourceId = siteId;
      }
      await tx
        .update(accidents)
        .set(changes)
        .where(eq(accidents.itemId, document.itemId));
      return document.itemId;
    });

    if (outcome === "missing") {
      return { ok: false, message: "This source no longer exists." };
    }
    if (outcome === "last") {
      return {
        ok: false,
        message: "An incident needs at least one source. Add another first.",
      };
    }
    revalidateIncident(outcome);
    return { ok: true };
  } catch (error) {
    console.error("Unable to remove incident source:", error);
    return { ok: false, message: "Couldn't remove the source. Try again." };
  }
}

export type AddSourceResult =
  { ok: true; id: string } | { ok: false; message: string };

// Paste a link to add it as evidence, titled by its address. The page itself
// isn't fetched.
export async function addIncidentSource(
  itemId: string,
  link: string,
): Promise<AddSourceResult> {
  const user = await requireAdmin();
  const url = typeof link === "string" ? normalizeSourceUrl(link) : null;
  if (!isUuid(itemId)) {
    return { ok: false, message: "This incident no longer exists." };
  }
  if (!url) {
    return {
      ok: false,
      message: "Paste a full link, starting with http:// or https://.",
    };
  }

  try {
    const [existing] = await db
      .select({ id: itemSources.id })
      .from(itemSources)
      .where(and(eq(itemSources.itemId, itemId), eq(itemSources.url, url)));
    if (existing) {
      return { ok: false, message: "That link is already a source here." };
    }

    const siteId = await siteForUrl(url);

    const inserted = await db.transaction(async tx => {
      const [row] = await tx
        .insert(itemSources)
        .values({
          itemId,
          url,
          sourceId: siteId,
          title: linkTitle(url),
          format: /\.pdf$/i.test(new URL(url).pathname) ? "pdf" : "web",
          addedBy: user.userId,
        })
        .onConflictDoNothing()
        .returning({ id: itemSources.id });
      if (!row) return null;

      const [incident] = await tx
        .update(accidents)
        .set({ editedAt: new Date().toISOString() })
        .where(eq(accidents.itemId, itemId))
        .returning({ id: accidents.itemId });
      if (!incident) tx.rollback();
      return row;
    });
    if (!inserted) {
      return { ok: false, message: "That link is already a source here." };
    }

    revalidateIncident(itemId);
    return { ok: true, id: inserted.id };
  } catch (error) {
    if ((error as Error)?.message?.includes("Rollback")) {
      return { ok: false, message: "This incident no longer exists." };
    }
    console.error("Unable to add incident source:", error);
    return { ok: false, message: "Couldn't add the source. Try again." };
  }
}

export type PatternOption = {
  id: string;
  title: string;
  priority: PatternPriority;
  incidentCount: number;
};

// For the Add to pattern picker: recently updated first, filtered by title.
export async function findPatterns(query: string): Promise<PatternOption[]> {
  await requireAdmin();
  const search = typeof query === "string" ? query.trim().slice(0, 200) : "";

  const rows = await db
    .select({
      id: patterns.patternId,
      title: patterns.title,
      priority: patterns.priority,
      itemIds: patterns.itemIds,
    })
    .from(patterns)
    .where(
      and(
        notArchived,
        search
          ? ilike(patterns.title, `%${search.replace(/[\\%_]/g, "\\$&")}%`)
          : undefined,
      ),
    )
    .orderBy(desc(patterns.updatedAt))
    .limit(30);

  return rows.map(row => ({
    id: row.id,
    title: row.title,
    priority: row.priority ?? "Unassessed",
    incidentCount: row.itemIds?.length ?? 0,
  }));
}

export type PatternMembershipResult =
  { ok: true } | { ok: false; message: string };

// Adds this incident to some patterns and takes it out of others, without
// touching anyone else's changes to those patterns.
export async function setIncidentPatterns(
  itemId: string,
  add: string[],
  remove: string[],
): Promise<PatternMembershipResult> {
  await requireAdmin();
  if (
    !isUuid(itemId) ||
    !Array.isArray(add) ||
    !Array.isArray(remove) ||
    ![...add, ...remove].every(isUuid)
  ) {
    return { ok: false, message: "Choose patterns to change." };
  }
  if (!add.length && !remove.length) return { ok: true };

  const ids = (list: string[]) =>
    sql`array[${sql.join(
      list.map(id => sql`${id}`),
      sql`, `,
    )}]::uuid[]`;

  try {
    await db.transaction(async tx => {
      if (add.length) {
        await tx
          .update(patterns)
          .set({
            itemIds: sql`array_append(coalesce(${patterns.itemIds}, '{}'::uuid[]), ${itemId}::uuid)`,
            updatedAt: sql`now()`,
          })
          .where(
            and(
              sql`${patterns.patternId} = any(${ids(add)})`,
              sql`not (${itemId}::uuid = any(coalesce(${patterns.itemIds}, '{}'::uuid[])))`,
              sql`exists (select 1 from ${accidents} where ${accidents.itemId} = ${itemId}::uuid)`,
              notArchived,
            ),
          );
      }
      if (remove.length) {
        await tx
          .update(patterns)
          .set({
            itemIds: sql`array_remove(${patterns.itemIds}, ${itemId}::uuid)`,
            updatedAt: sql`now()`,
          })
          .where(
            and(
              sql`${patterns.patternId} = any(${ids(remove)})`,
              sql`${itemId}::uuid = any(${patterns.itemIds})`,
              notArchived,
            ),
          );
      }
    });
  } catch (error) {
    console.error("Unable to update incident patterns:", error);
    return { ok: false, message: "Couldn't update the patterns. Try again." };
  }

  revalidateIncident(itemId);
  revalidatePath("/");
  return { ok: true };
}
