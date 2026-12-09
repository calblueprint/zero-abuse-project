import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { accidents } from "@/db/schema";
import { requireApprovedUser } from "@/lib/auth/access";

// Older databases have no restricted incidents. Keep existing reads working
// until the new column is deployed; all new restricted writes require it.
export const sharedIncident = sql`coalesce((to_jsonb(${accidents})->>'admin_only')::boolean, false) = false`;

// Server queries use a privileged connection, so enforce visibility here even
// though the tables themselves have RLS and no client read policies.
export async function restrictedUploadsAvailable() {
  const result = await db.execute<{ available: boolean }>(sql`
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'itel_items' and column_name = 'admin_only'
    ) as available
  `);
  return result.rows[0]?.available === true;
}

export async function incidentVisibility() {
  const { isAdmin } = await requireApprovedUser();
  return isAdmin ? sql`true` : sharedIncident;
}
