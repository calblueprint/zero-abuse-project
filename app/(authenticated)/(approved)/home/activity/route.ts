import { getLatestUnviewedPatterns } from "@/db/queries/patterns";
import { requireApprovedUser } from "@/lib/auth/access";

export async function GET() {
  const user = await requireApprovedUser();
  const activity = await getLatestUnviewedPatterns(
    user.userId,
    4,
    new Date().toISOString(),
  );

  return Response.json(activity, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
