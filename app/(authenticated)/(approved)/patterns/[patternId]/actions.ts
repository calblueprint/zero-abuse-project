"use server";

import type { PatternPriority } from "@/lib/library/pattern-filters";
import { revalidatePath } from "next/cache";
import { and, desc, eq, ilike, sql } from "drizzle-orm";
import { db } from "@/db";
import { sharedIncident } from "@/db/queries/incident-access";
import { notArchived } from "@/db/queries/patterns";
import { recordRecentlyAccessed } from "@/db/queries/recently-accessed";
import { accidents, patterns } from "@/db/schema";
import { requireAdmin } from "@/lib/auth/access";
import { formatIncidentType } from "@/lib/library/incidents";
import { priorityOptions } from "@/lib/library/pattern-filters";
import { toIsoTimestamp } from "@/lib/utils";
import { isUuid } from "@/lib/validation/uuid";

export type PatternActionResult = { ok: true } | { ok: false; message: string };

const failed = (message: string) => ({ ok: false as const, message });
// Also the answer for archived patterns, which can't be changed.
const NOT_FOUND = failed("This pattern no longer exists or is archived.");

const uuidArray = (ids: string[]) =>
  sql`array[${sql.join(
    ids.map(id => sql`${id}`),
    sql`, `,
  )}]::uuid[]`;

function revalidatePattern(patternId: string) {
  revalidatePath(`/patterns/${patternId}`);
  revalidatePath("/library");
  revalidatePath("/");
}

export async function recordPatternVisit(patternId: string): Promise<void> {
  if (
    isUuid(patternId) &&
    (await recordRecentlyAccessed(patternId, "pattern"))
  ) {
    revalidatePath("/");
    revalidatePath("/library");
  }
}

export async function setPatternPriority(
  patternId: string,
  priority: PatternPriority,
): Promise<PatternActionResult> {
  await requireAdmin();
  if (!isUuid(patternId) || !priorityOptions.includes(priority)) {
    return failed("Choose a priority.");
  }

  try {
    const [updated] = await db
      .update(patterns)
      .set({ priority, updatedAt: sql`now()` })
      .where(and(eq(patterns.patternId, patternId), notArchived))
      .returning({ id: patterns.patternId });
    if (!updated) return NOT_FOUND;
  } catch (error) {
    console.error("Unable to set pattern priority:", error);
    return failed("Couldn't change the priority. Try again.");
  }

  revalidatePattern(patternId);
  return { ok: true };
}

// Adds and removes in one statement, so two people editing the same pattern
// don't overwrite each other's changes. Keeps the existing order.
export async function updatePatternIncidents(
  patternId: string,
  add: string[],
  remove: string[],
): Promise<PatternActionResult> {
  await requireAdmin();
  if (
    !isUuid(patternId) ||
    !Array.isArray(add) ||
    !Array.isArray(remove) ||
    ![...add, ...remove].every(isUuid)
  ) {
    return failed("Choose incidents to change.");
  }
  if (!add.length && !remove.length) return { ok: true };

  try {
    const [updated] = await db
      .update(patterns)
      .set({
        itemIds: sql`(
          select coalesce(array_agg(kept.id order by kept.position), '{}'::uuid[])
          from (
            select entry.id, min(entry.position) as position
            from unnest(
              coalesce(${patterns.itemIds}, '{}'::uuid[]) || (
                select coalesce(array_agg(${accidents.itemId}), '{}'::uuid[])
                from ${accidents}
                where ${accidents.itemId} = any(${uuidArray(add)}) and ${sharedIncident}
              )
            ) with ordinality as entry(id, position)
            where entry.id <> all(${uuidArray(remove)})
            group by entry.id
          ) as kept
        )`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(patterns.patternId, patternId), notArchived))
      .returning({ id: patterns.patternId });
    if (!updated) return NOT_FOUND;
  } catch (error) {
    console.error("Unable to update pattern incidents:", error);
    return failed("Couldn't update the incidents. Try again.");
  }

  revalidatePattern(patternId);
  return { ok: true };
}

export type PatternChanges = {
  title?: string;
  summary?: string;
  whatChanged?: string;
};

// Saves only the fields someone changed in edit mode.
export async function updatePattern(
  patternId: string,
  changes: PatternChanges,
): Promise<PatternActionResult> {
  await requireAdmin();
  if (!isUuid(patternId) || !changes || typeof changes !== "object") {
    return NOT_FOUND;
  }

  const values: Partial<typeof patterns.$inferInsert> = {};
  if (changes.title !== undefined) {
    const title = String(changes.title).trim();
    if (!title) return failed("Give the pattern a title.");
    if (title.length > 300) {
      return failed("Keep the title under 300 characters.");
    }
    values.title = title;
  }
  if (changes.summary !== undefined) {
    const summary = String(changes.summary).trim();
    if (summary.length > 10000) {
      return failed("Keep the summary under 10,000 characters.");
    }
    values.description = summary || null;
  }
  if (changes.whatChanged !== undefined) {
    const whatChanged = String(changes.whatChanged).trim();
    if (whatChanged.length > 1000) {
      return failed("Keep What changed under 1,000 characters.");
    }
    values.whySurfaced = whatChanged || null;
  }
  if (!Object.keys(values).length) return { ok: true };

  try {
    const [updated] = await db
      .update(patterns)
      .set({ ...values, updatedAt: sql`now()` })
      .where(and(eq(patterns.patternId, patternId), notArchived))
      .returning({ id: patterns.patternId });
    if (!updated) return NOT_FOUND;
  } catch (error) {
    console.error("Unable to update pattern:", error);
    return failed("Couldn't save your changes. Try again.");
  }

  revalidatePattern(patternId);
  return { ok: true };
}

export type ArchiveResult =
  { ok: true; previousStatus: string | null } | { ok: false; message: string };

export async function archivePattern(
  patternId: string,
): Promise<ArchiveResult> {
  await requireAdmin();
  if (!isUuid(patternId)) return NOT_FOUND;

  // One statement, so a second archive can't record "archived" as the
  // status to go back to.
  try {
    const {
      rows: [row],
    } = await db.execute<{ previous: string | null }>(sql`
      update ${patterns} as current
      set signal_status = 'archived', updated_at = now()
      from ${patterns} as before
      where current.trend_id = ${patternId}::uuid
        and before.trend_id = current.trend_id
        and lower(trim(coalesce(before.signal_status, ''))) <> 'archived'
      returning before.signal_status as previous
    `);
    if (!row) return failed("This pattern is already archived.");

    revalidatePattern(patternId);
    return { ok: true, previousStatus: row.previous };
  } catch (error) {
    console.error("Unable to archive pattern:", error);
    return failed("Couldn't archive the pattern. Try again.");
  }
}

// Undo after archiving: puts back the status it had before.
export async function restorePattern(
  patternId: string,
  previousStatus: string | null = null,
): Promise<PatternActionResult> {
  await requireAdmin();
  const status =
    typeof previousStatus === "string" &&
    previousStatus.trim().toLowerCase() !== "archived"
      ? previousStatus.slice(0, 64)
      : null;
  if (!isUuid(patternId)) return NOT_FOUND;

  try {
    const [updated] = await db
      .update(patterns)
      .set({ signalStatus: status, updatedAt: sql`now()` })
      .where(
        and(
          eq(patterns.patternId, patternId),
          sql`lower(trim(coalesce(${patterns.signalStatus}, ''))) = 'archived'`,
        ),
      )
      .returning({ id: patterns.patternId });
    if (!updated) return NOT_FOUND;
  } catch (error) {
    console.error("Unable to restore pattern:", error);
    return failed("Couldn't restore the pattern. Try again.");
  }

  revalidatePattern(patternId);
  return { ok: true };
}

export type IncidentOption = {
  id: string;
  title: string;
  type: string | null;
  publishedAt: string | null;
};

// For the Add incident picker: newest first, filtered by title.
export async function findIncidents(query: string): Promise<IncidentOption[]> {
  await requireAdmin();
  const search = typeof query === "string" ? query.trim().slice(0, 200) : "";

  const rows = await db
    .select({
      id: accidents.itemId,
      title: accidents.title,
      intelType: accidents.intelType,
      publishedAt: accidents.publishedAt,
    })
    .from(accidents)
    .where(
      and(
        sharedIncident,
        search
          ? ilike(accidents.title, `%${search.replace(/[\\%_]/g, "\\$&")}%`)
          : undefined,
      ),
    )
    .orderBy(
      desc(sql`coalesce(${accidents.publishedAt}, ${accidents.addedAt})`),
    )
    .limit(30);

  return rows.map(row => ({
    id: row.id,
    title: row.title?.trim() || "Untitled incident",
    type: formatIncidentType(row.intelType),
    publishedAt: toIsoTimestamp(row.publishedAt),
  }));
}
