import "server-only";
import type { ItemLocation } from "@/lib/research-library/locations";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { itemLocations } from "@/db/schema";

/** Every resolved place an item mentions, for the research library filters. */
export async function getItemLocations(): Promise<ItemLocation[]> {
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
    .from(itemLocations);
}
