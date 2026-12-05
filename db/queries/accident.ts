import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { accidents, sources } from "@/db/schema";
import { toIsoTimestamp } from "@/lib/utils";

// Each accident currently has one source_id. There is no multi-source relation.
export async function getAccident(itemId: string) {
  const [item] = await db
    .select({
      itemId: accidents.itemId,
      title: accidents.title,
      summary: accidents.tldr,
      intelType: accidents.intelType,
      publishedAt: accidents.publishedAt,
      editedAt: accidents.editedAt,
      sourceName: sources.name,
      sourceType: sources.type,
    })
    .from(accidents)
    .innerJoin(sources, eq(accidents.sourceId, sources.sourceId))
    .where(eq(accidents.itemId, itemId))
    .limit(1);
  return item
    ? {
        ...item,
        publishedAt: toIsoTimestamp(item.publishedAt),
        editedAt: toIsoTimestamp(item.editedAt),
      }
    : null;
}

export type AccidentDetail = NonNullable<
  Awaited<ReturnType<typeof getAccident>>
>;
