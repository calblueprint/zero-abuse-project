import { cookies } from "next/headers";
import { getLatestPatterns } from "@/db/queries/patterns";
import { requireApprovedUser } from "@/lib/auth/access";
import { toIsoTimestamp } from "@/lib/utils";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return new Response("Forbidden", { status: 403 });
  }

  const user = await requireApprovedUser();
  const cookieStore = await cookies();
  const name = `home-visit-${user.userId}`;
  const now = new Date().toISOString();
  const previousVisit = toIsoTimestamp(cookieStore.get(name)?.value ?? null);
  const since = previousVisit && previousVisit <= now ? previousVisit : null;
  const activity = await getLatestPatterns(4, since, now);

  cookieStore.set(name, now, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/home/activity",
    maxAge: 365 * 24 * 60 * 60,
  });

  return Response.json({ ...activity, since, through: now });
}
