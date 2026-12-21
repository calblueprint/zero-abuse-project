"use server";

import type { PatternPriority } from "@/lib/library/pattern-filters";
import { revalidatePath } from "next/cache";
import { and, desc, eq, ilike, sql } from "drizzle-orm";
import { db } from "@/db";
import { sharedIncident } from "@/db/queries/incident-access";
import { notArchived } from "@/db/queries/patterns";
import { recordRecentlyAccessed } from "@/db/queries/recently-accessed";
import { accidents, itemArticles, patterns } from "@/db/schema";
import { requireAdmin } from "@/lib/auth/access";
import { parseClassificationLabels } from "@/lib/library/format-intel-type";
import INTELLIGENCE_TAXONOMY from "@/lib/library/taxonomy";
import { isUuid } from "@/lib/validation/uuid";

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
  const type = changes.type;
  if (type !== undefined && !INTELLIGENCE_TAXONOMY.intelTypes.includes(type)) {
    return { ok: false, message: "Choose a type from the list." };
  }
  if (changes.date !== undefined) {
    const date = String(changes.date);
    const time = /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? Date.parse(`${date}T00:00:00Z`)
      : NaN;
    // Date.parse rolls 31 Feb over into March; refuse instead.
    if (
      !Number.isFinite(time) ||
      new Date(time).toISOString().slice(0, 10) !== date
    ) {
      return { ok: false, message: "Enter a valid date." };
    }
    values.publishedAt = new Date(time).toISOString();
  }
  if (type === undefined && !Object.keys(values).length) return { ok: true };

  try {
    const update = (
      client: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
    ) =>
      client
        .update(accidents)
        .set({ ...values, editedAt: new Date().toISOString() })
        .where(eq(accidents.itemId, itemId))
        .returning({ itemId: accidents.itemId });

    const [updated] =
      type === undefined
        ? await update(db)
        : await db.transaction(async tx => {
            const [current] = await tx
              .select({ intelType: accidents.intelType })
              .from(accidents)
              .where(eq(accidents.itemId, itemId))
              .for("update");
            if (!current) return [];

            const others = parseClassificationLabels(current.intelType).slice(
              1,
            );
            values.intelType = JSON.stringify([
              type,
              ...others.filter(label => label !== type),
            ]);
            return update(tx);
          });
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

// Takes a source that was added by hand off the incident. Its own source and
// articles the pipeline matched stay.
export async function removeIncidentSource(
  itemId: string,
  sourceId: string,
): Promise<IncidentUpdateResult> {
  await requireAdmin();
  if (!isUuid(itemId) || !isUuid(sourceId)) {
    return { ok: false, message: "This source no longer exists." };
  }

  try {
    const removed = await db.transaction(async tx => {
      const [source] = await tx
        .delete(itemArticles)
        .where(
          and(
            eq(itemArticles.articleId, sourceId),
            eq(itemArticles.itemId, itemId),
            eq(itemArticles.articleText, ""),
          ),
        )
        .returning({ url: itemArticles.url });
      if (!source) return false;
      await tx
        .update(accidents)
        .set({
          sourceUrls: sql`array_remove(${accidents.sourceUrls}, ${source.url})`,
          editedAt: sql`now()`,
        })
        .where(eq(accidents.itemId, itemId));
      return true;
    });
    if (!removed) {
      return { ok: false, message: "This source no longer exists." };
    }
  } catch (error) {
    console.error("Unable to remove incident source:", error);
    return { ok: false, message: "Couldn't remove this source. Try again." };
  }

  revalidatePath(`/accidents/${itemId}`);
  return { ok: true };
}

export async function setIncidentArchived(
  itemId: string,
  archived: boolean,
): Promise<IncidentUpdateResult> {
  await requireAdmin();
  if (!isUuid(itemId) || typeof archived !== "boolean") {
    return { ok: false, message: "Invalid incident archive request." };
  }

  try {
    const [incident] = await db
      .update(accidents)
      .set({
        archivedAt: archived
          ? sql`coalesce(${accidents.archivedAt}, now())`
          : null,
      })
      .where(eq(accidents.itemId, itemId))
      .returning({ id: accidents.itemId });
    if (!incident) {
      return { ok: false, message: "This incident no longer exists." };
    }
  } catch (error) {
    console.error("Unable to change incident archive status:", error);
    return {
      ok: false,
      message: archived
        ? "Couldn't archive this incident. Try again."
        : "Couldn't restore this incident. Try again.",
    };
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

function revalidateIncident(itemId: string) {
  revalidatePath(`/accidents/${itemId}`);
  revalidatePath("/patterns/[patternId]", "page");
  revalidatePath("/library");
  revalidatePath("/accidents");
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
  { ok: true; added: number; removed: number } | { ok: false; message: string };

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
  if (!add.length && !remove.length) return { ok: true, added: 0, removed: 0 };

  const ids = (list: string[]) =>
    sql`array[${sql.join(
      list.map(id => sql`${id}`),
      sql`, `,
    )}]::uuid[]`;

  // Archived or deleted patterns are skipped, so count what really changed.
  let added = 0;
  let removed = 0;
  try {
    const updated = await db.transaction(async tx => {
      if (add.length) {
        const [shareable] = await tx
          .select({ id: accidents.itemId })
          .from(accidents)
          .where(and(eq(accidents.itemId, itemId), sharedIncident));
        if (!shareable) return false;
        const rows = await tx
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
          )
          .returning({ id: patterns.patternId });
        added = rows.length;
      }
      if (remove.length) {
        const rows = await tx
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
          )
          .returning({ id: patterns.patternId });
        removed = rows.length;
      }
      return true;
    });
    if (!updated)
      return {
        ok: false,
        message:
          "This incident is unavailable or admin-only and can’t be added to shared patterns.",
      };
  } catch (error) {
    console.error("Unable to update incident patterns:", error);
    return { ok: false, message: "Couldn't update the patterns. Try again." };
  }

  revalidateIncident(itemId);
  revalidatePath("/");
  return { ok: true, added, removed };
}
