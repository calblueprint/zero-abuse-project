"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { recordRecentlyAccessed } from "@/db/queries/recently-accessed";
import { accidents } from "@/db/schema";
import { requireAdmin } from "@/lib/auth/access";
import { isUuid } from "@/lib/validation/uuid";

export type SummaryUpdateResult = {
  ok: boolean;
  message: string;
  summary?: string;
  editedAt?: string;
};

export async function updateAccidentSummary(
  itemId: string,
  summary: string,
): Promise<SummaryUpdateResult> {
  await requireAdmin();
  if (!isUuid(itemId)) return { ok: false, message: "Invalid accident ID." };
  if (typeof summary !== "string" || !summary.trim()) {
    return { ok: false, message: "Enter a summary before saving." };
  }
  const trimmed = summary.trim();
  if (trimmed.length > 10000) {
    return { ok: false, message: "Summary must be 10,000 characters or less." };
  }
  const editedAt = new Date().toISOString();
  try {
    const [updated] = await db
      .update(accidents)
      .set({ tldr: trimmed, editedAt })
      .where(eq(accidents.itemId, itemId))
      .returning({ itemId: accidents.itemId });
    if (!updated) return { ok: false, message: "Accident not found." };
    revalidatePath(`/accidents/${itemId}`);
    revalidatePath("/library");
    revalidatePath("/accidents");
    return { ok: true, message: "Summary saved.", summary: trimmed, editedAt };
  } catch (error) {
    console.error("Unable to update accident summary:", error);
    return {
      ok: false,
      message: "Unable to save the summary. Please try again.",
    };
  }
}

export async function recordAccidentVisit(itemId: string): Promise<void> {
  if (!isUuid(itemId)) return;
  if (await recordRecentlyAccessed(itemId)) {
    revalidatePath("/");
  }
}
