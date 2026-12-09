"use server";

import type { SourceFields, SourceFormState } from "./validation";
import { revalidatePath } from "next/cache";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { accidents, sources } from "@/db/schema";
import { sourceUrlKey } from "@/db/source-url";
import { requireAdmin } from "@/lib/auth/access";
import { isUuid } from "@/lib/validation/uuid";
import { parseSourceFormData } from "./validation";

async function setSourceActive(sourceId: string, isActive: boolean) {
  const [updatedSource] = await db
    .update(sources)
    .set({ isActive })
    .where(and(eq(sources.sourceId, sourceId), eq(sources.isActive, !isActive)))
    .returning({ sourceId: sources.sourceId });

  return Boolean(updatedSource);
}

async function getDuplicateSourceState(
  fields: SourceFields,
  url: string,
): Promise<SourceFormState | undefined> {
  const [match] = await db
    .select({
      sourceId: sources.sourceId,
      name: sources.name,
      isActive: sources.isActive,
    })
    .from(sources)
    .where(eq(sourceUrlKey(sources.baseUrl), sourceUrlKey(url)))
    .orderBy(desc(sources.isActive))
    .limit(1);

  if (match?.isActive) {
    return {
      fields,
      errors: { url: `This source already exists as "${match.name}".` },
    };
  }

  if (match) {
    return { fields, inactiveMatch: match };
  }
}

export async function addSource(
  _prevState: SourceFormState,
  formData: FormData,
): Promise<SourceFormState> {
  const admin = await requireAdmin();
  const reactivateId = formData.get("reactivateId");
  const result = parseSourceFormData(formData);
  const { fields } = result;

  try {
    if (reactivateId !== null) {
      if (
        !isUuid(reactivateId) ||
        !(await setSourceActive(reactivateId, true))
      ) {
        return {
          fields,
          message: "That source has changed. Please try again.",
        };
      }
    } else if (!result.success) {
      return { fields, errors: result.errors };
    } else {
      const { data } = result;
      const duplicate = await getDuplicateSourceState(fields, data.url);
      if (duplicate) return duplicate;

      const [addedSource] = await db
        .insert(sources)
        .values({
          name: data.name,
          tier: data.tier,
          type: data.type,
          baseUrl: data.url,
          addedAt: new Date().toISOString(),
          addedBy: admin.userId,
        })
        .onConflictDoNothing()
        .returning({ sourceId: sources.sourceId });

      if (!addedSource) {
        return (
          (await getDuplicateSourceState(fields, data.url)) ?? {
            fields,
            message: "That source has changed. Please try again.",
          }
        );
      }
    }
  } catch (error) {
    console.error("Saving source failed:", error);
    return { fields, message: "Something went wrong. Please try again." };
  }

  revalidatePath("/admin/sources");
  revalidatePath("/");
  return { status: reactivateId === null ? "added" : "reactivated" };
}

export async function updateSource(
  sourceId: string,
  _prevState: SourceFormState,
  formData: FormData,
): Promise<SourceFormState> {
  await requireAdmin();
  const result = parseSourceFormData(formData);
  if (!result.success) return { fields: result.fields, errors: result.errors };
  if (!isUuid(sourceId))
    return { fields: result.fields, message: "Invalid source." };

  const { data, fields } = result;
  try {
    const [duplicate] = await db
      .select({ name: sources.name })
      .from(sources)
      .where(
        and(
          eq(sourceUrlKey(sources.baseUrl), sourceUrlKey(data.url)),
          ne(sources.sourceId, sourceId),
        ),
      )
      .limit(1);
    if (duplicate) {
      return {
        fields,
        errors: { url: `This source already exists as "${duplicate.name}".` },
      };
    }

    const [updated] = await db
      .update(sources)
      .set({
        name: data.name,
        baseUrl: data.url,
        type: data.type,
        tier: data.tier,
      })
      .where(eq(sources.sourceId, sourceId))
      .returning({ sourceId: sources.sourceId });
    if (!updated)
      return { fields, message: "Source not found. Refresh and try again." };
  } catch (error) {
    console.error("Updating source failed:", error);
    return { fields, message: "Something went wrong. Please try again." };
  }

  revalidatePath("/admin/sources");
  return { status: "updated" };
}

export async function getSourceRelatedItems(sourceId: string) {
  await requireAdmin();
  if (!isUuid(sourceId)) return [];

  const rows = await db
    .select({
      itemId: accidents.itemId,
      title: accidents.title,
      intelType: accidents.intelType,
      geography: accidents.geography,
      date: sql<
        string | null
      >`coalesce(${accidents.publishedAt}, ${accidents.addedAt})`,
    })
    .from(accidents)
    .where(eq(accidents.sourceId, sourceId))
    .orderBy(
      desc(sql`coalesce(${accidents.publishedAt}, ${accidents.addedAt})`),
    )
    .limit(3);

  return rows.map(row => ({
    ...row,
    date: row.date ? new Date(row.date).toISOString() : null,
  }));
}

export type SourceStatusResult = { ok: boolean; message: string };

async function updateSourceStatus(
  sourceId: unknown,
  isActive: boolean,
): Promise<SourceStatusResult> {
  await requireAdmin();

  if (!isUuid(sourceId)) {
    return { ok: false, message: "The selected source is invalid." };
  }

  try {
    const updated = await setSourceActive(sourceId, isActive);

    // Refresh either way: a stale row means the list is out of date.
    revalidatePath("/admin/sources");
    revalidatePath("/");

    if (!updated) {
      return {
        ok: false,
        message: "That source has changed. Please try again.",
      };
    }
  } catch (error) {
    console.error("Updating source status failed:", error);
    return { ok: false, message: "Something went wrong. Please try again." };
  }

  return {
    ok: true,
    message: isActive ? "Source resumed" : "Source paused",
  };
}

export async function deactivateSource(sourceId: string) {
  return updateSourceStatus(sourceId, false);
}

export async function reactivateSource(sourceId: string) {
  return updateSourceStatus(sourceId, true);
}
