"use server";

import { revalidatePath } from "next/cache";
import { recordRecentlyAccessed } from "@/db/queries/recently-accessed";
import { isUuid } from "@/lib/validation/uuid";

export async function recordPatternVisit(patternId: string): Promise<void> {
  if (
    isUuid(patternId) &&
    (await recordRecentlyAccessed(patternId, "pattern"))
  ) {
    revalidatePath("/");
  }
}
