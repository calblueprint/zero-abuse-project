import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { getAccidentSourceUrl } from "@/db/queries/library";
import { recordRecentlyAccessed } from "@/db/queries/recently-accessed";
import { requireApprovedUser } from "@/lib/auth/access";
import { isUuid } from "@/lib/validation/uuid";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return new Response("Forbidden", { status: 403 });
  }

  await requireApprovedUser();

  let itemId: string;
  // Set to open a source attached to the incident instead of its own.
  let sourceId: string | undefined;
  try {
    const formData = await request.formData();
    const values = formData.getAll("itemId");
    const sources = formData.getAll("sourceId");
    if (
      values.length !== 1 ||
      !isUuid(values[0]) ||
      sources.length > 1 ||
      (sources.length === 1 && !isUuid(sources[0]))
    ) {
      return new Response("Invalid accident ID", { status: 400 });
    }
    itemId = values[0];
    sourceId = sources.length === 1 ? String(sources[0]) : undefined;
  } catch {
    return new Response("Invalid request body", { status: 400 });
  }

  let sourceUrl: string;
  try {
    const url = await getAccidentSourceUrl(itemId, sourceId);
    if (url === null)
      return new Response("Accident not found", { status: 404 });
    sourceUrl = url;
  } catch (error) {
    console.error("Failed to load accident source:", error);
    return new Response("Unable to open accident", { status: 500 });
  }

  let destination: URL;
  try {
    destination = new URL(sourceUrl);
    if (destination.protocol !== "http:" && destination.protocol !== "https:") {
      return new Response("Invalid accident source", { status: 422 });
    }
  } catch {
    return new Response("Invalid accident source", { status: 422 });
  }

  try {
    if (!(await recordRecentlyAccessed(itemId))) {
      console.warn("Accident was not recorded in recent history:", itemId);
    }
  } catch (error) {
    unstable_rethrow(error);
    console.error("Failed to record recently accessed accident:", error);
  }

  const response = NextResponse.redirect(destination, 303);
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
