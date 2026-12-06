import { alias, pgSchema, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

// Read-only view of Supabase's auth.users. Kept out of schema.ts so
// drizzle-kit never generates migrations for the auth schema.
const authUsersTable = pgSchema("auth").table("users", {
  id: uuid("id").primaryKey(),
  email: varchar("email"),
  // Set once the person has opened their invite (or confirmed their sign-up).
  emailConfirmedAt: timestamp("email_confirmed_at", {
    withTimezone: true,
    mode: "string",
  }),
  // Sign-up time, or invite time for invited people.
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }),
});

// Aliased so it can be joined with public.users, which has the same name.
export const authAccounts = alias(authUsersTable, "auth_accounts");
