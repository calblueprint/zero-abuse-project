import "server-only";
import type { ItemLocation } from "@/lib/research-library/locations";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { itemLocations } from "@/db/schema";

export async function getItemLocations(
  itemIds: string[],
): Promise<ItemLocation[]> {
  if (!itemIds.length) return [];
  return db
    .select({
      itemId: itemLocations.itemId,
      countryCode: itemLocations.countryCode,
      stateCode: itemLocations.stateCode,
      countyName: itemLocations.countyName,
      city: itemLocations.city,
      regions: itemLocations.regions,
      rawCountry: sql<string | null>`${itemLocations.rawExtracted}->>'country'`,
    })
    .from(itemLocations)
    .where(sql`${itemLocations.itemId} = any(${sql.param(itemIds)}::uuid[])`);
}
