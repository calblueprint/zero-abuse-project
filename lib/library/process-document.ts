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

// One isolated process per upload. Bytes travel over stdin, never through files.
export function processDocument(
  bytes: Buffer,
  filename: string,
  metadata: DocumentMetadata,
  signal?: AbortSignal,
) {
  return runImport(
    ["scripts.documents.cli", filename, JSON.stringify(metadata)],
    bytes,
    "Processing timed out. Upload a shorter excerpt and try again.",
    "Document processing failed. Please upload again.",
    signal,
  );
}

// Via URL: the Python worker fetches one public page with its own pinned,
// bounded client and never follows links. The request travels over stdin.
export function processUrl(request: UrlImportRequest, signal?: AbortSignal) {
  return runImport(
    ["scripts.documents.url_cli"],
    Buffer.from(JSON.stringify(request)),
    "Import timed out. Try again later or import the article as a PDF.",
    "URL import failed. Please try again.",
    signal,
  );
}

// Both import kinds share the per-instance process budget.
async function runImport(
  args: string[],
  input: Buffer,
  timeoutMessage: string,
  failureMessage: string,
  signal?: AbortSignal,
) {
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
        ["-B", "-m", ...args],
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
        reject(new DocumentProcessingError(timeoutMessage));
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
          resolve(result);
        } catch {
          reject(new DocumentProcessingError(failureMessage));
        }
      });
      child.stdin.end(input);
    });
  } finally {
    activeProcesses--;
  }
}
