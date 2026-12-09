import "server-only";
import { cache } from "react";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { accidents, savedGroups } from "@/db/schema";
import { requireApprovedUser } from "@/lib/auth/access";
import { incidentVisibility } from "./incident-access";

export const getSavedGroups = cache(async () => {
  const { userId } = await requireApprovedUser();
  const rows = await db
    .select({
      id: savedGroups.groupId,
      description: savedGroups.description,
      itemId: accidents.itemId,
      itemTitle: accidents.title,
    })
    .from(savedGroups)
    .leftJoin(
      accidents,
      and(
        eq(savedGroups.itemIds, accidents.itemId),
        await incidentVisibility(),
      ),
    )
    .where(eq(savedGroups.createdBy, userId))
    .orderBy(desc(savedGroups.createdAt), desc(savedGroups.groupId));

  return rows.map(({ id, description, itemId, itemTitle }) => ({
    id,
    label: description?.trim() || itemTitle?.trim() || "Untitled group",
    item: itemId
      ? { id: itemId, title: itemTitle?.trim() || "Untitled incident" }
      : null,
  }));
});

export type SavedGroup = Awaited<ReturnType<typeof getSavedGroups>>[number];
