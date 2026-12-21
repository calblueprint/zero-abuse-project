import "server-only";
import { spawn } from "node:child_process";
import path from "node:path";

export type DocumentMetadata = {
  uploaded_by: string;
  source_url: string | null;
  published_at: string | null;
  admin_only: boolean;
  // Adds the file as a source of this incident instead of importing it.
  item_id?: string;
};

export type DocumentResult = {
  status: "saved" | "duplicate" | "failed";
  message: string;
  itemId?: string;
};

let activeProcesses = 0;

export class DocumentProcessingError extends Error {}

export type UrlImportRequest = {
  url: string;
  uploaded_by: string;
  admin_only: boolean;
  // Adds the page as a source of this incident instead of importing it.
  item_id?: string;
};

// What one import sends to Python: the CLI's arguments locally, the same
// values as headers for the hosted worker, and the stdin or request body.
type ImportJob = {
  module: string;
  args: string[];
  headers: Record<string, string>;
  input: Buffer;
  timeoutMessage: string;
  failureMessage: string;
};

// Imports use the daily crawl's Gemini settings (CRAWL_INTEL_*).
export function importModelConfigured(env = process.env) {
  return Boolean(env.CRAWL_INTEL_API_KEY?.trim());
}

const WORKER_TIMEOUT_MS = 280_000;
const MIN_SECRET_LENGTH = 32;

export function processDocument(
  bytes: Buffer,
  filename: string,
  metadata: DocumentMetadata,
  signal?: AbortSignal,
) {
  const encoded = JSON.stringify(metadata);
  return runImport(
    {
      module: "scripts.documents.cli",
      args: [filename, encoded],
      headers: {
        "X-Document-Filename": encodeURIComponent(filename),
        "X-Document-Metadata": Buffer.from(encoded).toString("base64url"),
      },
      input: bytes,
      timeoutMessage:
        "Processing timed out. Upload a shorter excerpt and try again.",
      failureMessage: "Document processing failed. Please upload again.",
    },
    signal,
  );
}

// Via URL: the Python worker fetches one public page with its own pinned,
// bounded client and never follows links. The request travels as the body.
export function processUrl(request: UrlImportRequest, signal?: AbortSignal) {
  return runImport(
    {
      module: "scripts.documents.url_cli",
      args: [],
      headers: { "X-Import-Kind": "url" },
      input: Buffer.from(JSON.stringify(request)),
      timeoutMessage:
        "Import timed out. Try again later or import the article as a PDF.",
      failureMessage: "URL import failed. Please try again.",
    },
    signal,
  );
}

// Vercel's Node.js runtime has no Python, so there imports go to the
// project's Python Function (api/document_worker.py). Anywhere with a local
// Python environment, they run in a subprocess.
function runImport(job: ImportJob, signal?: AbortSignal) {
  const worker = documentWorkerUrl();
  return worker
    ? processRemotely(worker, job, signal)
    : processLocally(job, signal);
}

// Built only from server configuration, never from request headers, so the
// worker secret can't be sent to a host a client chose.
export function documentWorkerUrl(env = process.env) {
  const explicit = env.DOCUMENT_WORKER_URL?.trim();
  if (explicit) return explicit;
  if (env.VERCEL !== "1") return null;
  const host =
    env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL
      : env.VERCEL_URL;
  return host ? `https://${host}/api/document_worker` : null;
}

function parseResult(output: string) {
  const result = JSON.parse(output) as DocumentResult;
  if (
    !["saved", "duplicate", "failed"].includes(result.status) ||
    typeof result.message !== "string"
  )
    throw new DocumentProcessingError();
  if (
    result.status === "saved" &&
    (typeof result.itemId !== "string" || !result.itemId)
  )
    throw new DocumentProcessingError();
  return result;
}

async function processRemotely(
  url: string,
  job: ImportJob,
  signal?: AbortSignal,
) {
  const secret = process.env.DOCUMENT_WORKER_SECRET?.trim() ?? "";
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new DocumentProcessingError(
      "Document processor isn’t configured. Set DOCUMENT_WORKER_SECRET on the server.",
    );
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secret}`,
    "Content-Type": "application/octet-stream",
    ...job.headers,
  };
  // Preview deployments sit behind Vercel Deployment Protection.
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
  if (bypass) headers["x-vercel-protection-bypass"] = bypass;
  const timeout = AbortSignal.timeout(WORKER_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers,
      body: new Uint8Array(job.input),
      redirect: "error",
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new DocumentProcessingError(
      timeout.aborted
        ? job.timeoutMessage
        : "Document processor unavailable. Check the document worker deployment.",
    );
  }
  if (!response.ok) {
    throw new DocumentProcessingError(
      response.status === 401 || response.status === 503
        ? "Document processor rejected the request. Check DOCUMENT_WORKER_SECRET on the server."
        : "Document processor unavailable. Check the document worker deployment.",
    );
  }
  try {
    return parseResult(await response.text());
  } catch {
    throw new DocumentProcessingError(job.failureMessage);
  }
}

// One isolated process per import, sharing the per-instance process budget.
// Bytes travel over stdin, never through files.
async function processLocally(job: ImportJob, signal?: AbortSignal) {
  if (activeProcesses >= 2) {
    throw new DocumentProcessingError(
      "Document processor is busy. Please try again shortly.",
    );
  }
  activeProcesses++;
  try {
    return await new Promise<DocumentResult>((resolve, reject) => {
      const child = spawn(
        process.env.DOCUMENT_PYTHON ||
          path.join(process.cwd(), ".venv/bin/python"),
        ["-B", "-m", job.module, ...job.args],
        {
          cwd: process.cwd(),
          signal,
          killSignal: "SIGKILL",
          stdio: ["pipe", "pipe", "ignore"],
          env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
        },
      );
      let output = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new DocumentProcessingError(job.timeoutMessage));
      }, 240_000);
      child.on("error", () => {
        clearTimeout(timer);
        reject(
          new DocumentProcessingError(
            "Document processor unavailable. Check the Python setup.",
          ),
        );
      });
      child.stdout.on("data", (part: Buffer) => {
        output += part.toString();
        if (output.length > 128_000) {
          child.kill("SIGKILL");
        }
      });
      child.stdin.on("error", () => {});
      child.on("close", code => {
        clearTimeout(timer);
        try {
          if (code !== 0 || output.length > 128_000)
            throw new DocumentProcessingError();
          resolve(parseResult(output));
        } catch {
          reject(new DocumentProcessingError(job.failureMessage));
        }
      });
      child.stdin.end(job.input);
    });
  } finally {
    activeProcesses--;
  }
}
