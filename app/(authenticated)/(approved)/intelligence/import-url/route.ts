import { unstable_rethrow } from "next/navigation";
import { restrictedUploadsAvailable } from "@/db/queries/incident-access";
import { requireAdmin } from "@/lib/auth/access";
import {
  DocumentProcessingError,
  processUrl,
} from "@/lib/library/process-document";
import { isUuid } from "@/lib/validation/uuid";

export const runtime = "nodejs";
export const maxDuration = 300;
const MAX_BODY_BYTES = 4 * 1024;
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// First-pass checks only. The Python worker repeats them, resolves the host,
// pins a public address, and revalidates every redirect before connecting.
function validImportUrl(value: string) {
  if (!value || value.length > 2048 || /[\s\\\x00-\x1f\x7f]/.test(value))
    return false;
  try {
    const url = new URL(value);
    const defaultPort = url.protocol === "https:" ? "443" : "80";
    return (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !value
        .replace(/^[a-z]+:\/\//i, "")
        .split(/[/?#]/)[0]
        .includes("@") &&
      (url.port === "" || url.port === defaultPort) &&
      url.hostname.includes(".")
    );
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return json({ message: "Forbidden" }, 403);
  }
  const user = await requireAdmin();
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ message: "Expected a JSON request." }, 415);
  }
  const reader = request.body?.getReader();
  if (!reader) return json({ message: "Enter an article URL." }, 400);
  let body: unknown;
  try {
    const parts: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        return json({ message: "Request is too large." }, 413);
      }
      parts.push(value);
    }
    body = JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    return json({ message: "Invalid request." }, 400);
  }
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some(key => !["url", "adminOnly", "itemId"].includes(key))
  ) {
    return json({ message: "Invalid request." }, 400);
  }
  const { url, adminOnly = false, itemId } = body as Record<string, unknown>;
  // With itemId the page becomes a source of that incident: no model runs.
  if (itemId !== undefined && !isUuid(itemId)) {
    return json({ message: "Invalid incident." }, 400);
  }
  const model = process.env.DOCUMENT_INTEL_MODEL?.trim();
  if (
    !itemId &&
    (!model ||
      model === "openrouter/free" ||
      !process.env.OPENAI_API_KEY?.trim())
  ) {
    return json(
      {
        status: "failed",
        message:
          "URL imports need an approved document model and OpenRouter key configured on the server.",
      },
      503,
    );
  }
  if (typeof adminOnly !== "boolean") {
    return json({ message: "Invalid incident visibility." }, 400);
  }
  const value = typeof url === "string" ? url.trim() : "";
  if (!validImportUrl(value)) {
    return json(
      {
        status: "failed",
        message:
          "Enter a public HTTP or HTTPS article URL on the standard port, without a username or password.",
      },
      400,
    );
  }
  if (adminOnly && !(await restrictedUploadsAvailable())) {
    return json(
      { message: "Admin-only imports aren’t available on this database yet." },
      503,
    );
  }
  try {
    const result = await processUrl(
      {
        url: value,
        uploaded_by: user.userId,
        admin_only: adminOnly,
        ...(itemId ? { item_id: itemId } : {}),
      },
      request.signal,
    );
    return json(result, result.status === "failed" ? 422 : 200);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof DocumentProcessingError) {
      return json({ status: "failed", message: error.message }, 503);
    }
    // Never log fetched pages, extracted text, or provider errors.
    return json(
      {
        status: "failed",
        message:
          "Unable to import this URL. Check server configuration or try again.",
      },
      500,
    );
  }
}
