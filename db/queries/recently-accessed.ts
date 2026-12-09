import "server-only";
import type { RecentVisit } from "@/lib/library/recently-accessed-history";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { accidents, patterns, patternViews, users } from "@/db/schema";
import { requireApprovedUser } from "@/lib/auth/access";
import {
  parseRecentVisits,
  RECENT_HISTORY_LIMIT,
} from "@/lib/library/recently-accessed-history";
import { isUuid } from "@/lib/validation/uuid";
import { incidentVisibility } from "./incident-access";

export type RecentItem = RecentVisit & { title: string };

export async function recordRecentlyAccessed(
  itemId: string,
  kind: RecentVisit["kind"] = "accident",
): Promise<boolean> {
  const user = await requireApprovedUser();

  if (!isUuid(itemId)) throw new Error("Invalid item ID");

  const id = itemId.toLowerCase();
  const exists =
    kind === "pattern"
      ? sql`exists (select 1 from ${patterns} where ${patterns.patternId} = ${id}::uuid)`
      : sql`exists (select 1 from ${accidents} where ${accidents.itemId} = ${id}::uuid and ${accidents.archivedAt} is null and ${await incidentVisibility()})`;

  const updateRecent = (
    client: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
  ) =>
    client
      .update(users)
      .set({
        recentlyAccessed: sql`(
        jsonb_build_array(jsonb_build_object(
          'id', ${id}::text, 'kind', ${kind}::text, 'openedAt', ${new Date().toISOString()}::text
        )) || coalesce(
          (
            select jsonb_agg(previous.value order by previous.position)
            from (
              select entry.value, entry.position
              from jsonb_array_elements(
                case
                  when jsonb_typeof(${users.recentlyAccessed}::jsonb) = 'array'
                    then ${users.recentlyAccessed}::jsonb
                  else '[]'::jsonb
                end
              ) with ordinality as entry(value, position)
              where not coalesce(
                (entry.value->>'kind' = ${kind} and lower(entry.value->>'id') = ${id})
                or (${kind} = 'accident' and lower(entry.value #>> '{}') = ${id}),
                false
              )
              order by entry.position
              limit ${RECENT_HISTORY_LIMIT - 1}
            ) as previous
          ),
          '[]'::jsonb
        )
      )::json`,
      })
      .where(and(eq(users.userId, user.userId), exists))
      .returning({ userId: users.userId });

  if (kind !== "pattern") return (await updateRecent(db)).length > 0;

  return db.transaction(async tx => {
    const [updatedUser] = await updateRecent(tx);
    if (!updatedUser) return false;
    await tx
      .insert(patternViews)
      .values({ userId: user.userId, patternId: id })
      .onConflictDoNothing();
    return true;
  });
}

export async function getRecentVisits(): Promise<RecentVisit[]> {
  const user = await requireApprovedUser();
  const [profile] = await db
    .select({ recentlyAccessed: users.recentlyAccessed })
    .from(users)
    .where(eq(users.userId, user.userId))
    .limit(1);
  return parseRecentVisits(profile?.recentlyAccessed);
}

export async function getRecentlyAccessedItems(): Promise<RecentItem[]> {
  const visits = await getRecentVisits();
  const accidentIds = visits
    .filter(visit => visit.kind === "accident")
    .map(visit => visit.id);
  const patternIds = visits
    .filter(visit => visit.kind === "pattern")
    .map(visit => visit.id);

  const [accidentRows, patternRows] = await Promise.all([
    accidentIds.length
      ? db
          .select({ id: accidents.itemId, title: accidents.title })
          .from(accidents)
          .where(
            and(
              inArray(accidents.itemId, accidentIds),
              isNull(accidents.archivedAt),
              await incidentVisibility(),
            ),
          )
      : [],
    patternIds.length
      ? db
          .select({ id: patterns.patternId, title: patterns.title })
          .from(patterns)
          .where(inArray(patterns.patternId, patternIds))
      : [],
  ]);
  const titles = {
    accident: new Map(
      accidentRows.map(row => [
        row.id,
        row.title?.trim() || "Untitled accident",
      ]),
    ),
    pattern: new Map(patternRows.map(row => [row.id, row.title])),
  };

  return visits.flatMap(visit => {
    const title = titles[visit.kind].get(visit.id);
    return title !== undefined ? [{ ...visit, title }] : [];
  });
}
