"use client";

import type { ReactNode } from "react";
import { createContext, useContext, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Toast, { useToast } from "@/components/Toast";
import { isUuid } from "@/lib/validation/uuid";

const DocumentUploadContext = createContext<{
  startUpload: (data: FormData) => boolean;
  startUrlImport: (request: { url: string; adminOnly: boolean }) => boolean;
  uploading: boolean;
} | null>(null);

type ImportKind = "pdf" | "url";
const copy = {
  pdf: {
    started:
      "Uploading PDF. We’ll notify you here when it’s ready. Keep this tab open.",
    session: "Your session changed. Sign in and upload the PDF again.",
    duplicate: "This document is already in the Library.",
    failed: "Couldn’t create the incident. Try uploading again.",
    unconfirmed:
      "Couldn’t confirm the upload. Try again; repeat uploads won’t create duplicates.",
  },
  url: {
    started:
      "Importing the article. We’ll notify you here when it’s ready. Keep this tab open.",
    session: "Your session changed. Sign in and import the URL again.",
    duplicate: "This article is already in the Library.",
    failed: "Couldn’t create the incident. Try importing the URL again.",
    unconfirmed:
      "Couldn’t confirm the import. Try again; repeat imports won’t create duplicates.",
  },
} satisfies Record<ImportKind, Record<string, string>>;

export function useDocumentUpload() {
  const context = useContext(DocumentUploadContext);
  if (!context) throw new Error("Missing DocumentUploadProvider.");
  return context;
}

// Lives above the pages so a request survives closing the dialog or moving
// between signed-in pages in this tab. This is not a durable background job.
export default function DocumentUploadProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const { toast, showToast, hideToast, holdToast } = useToast();
  const active = useRef(false);
  const [uploading, setUploading] = useState(false);

  function start(kind: ImportKind, request: () => Promise<Response>) {
    if (active.current) return false;
    active.current = true;
    setUploading(true);
    showToast(copy[kind].started, undefined, "info");
    void finish(kind, request);
    return true;
  }

  function startUpload(data: FormData) {
    return start("pdf", () =>
      fetch("/intelligence/upload", { method: "POST", body: data }),
    );
  }

  function startUrlImport(request: { url: string; adminOnly: boolean }) {
    return start("url", () =>
      fetch("/intelligence/import-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      }),
    );
  }

  async function finish(kind: ImportKind, request: () => Promise<Response>) {
    try {
      const response = await request();
      if (response.redirected) {
        showToast(copy[kind].session, undefined, "error");
        return;
      }
      const result = await response.json();
      if (response.ok && result.status === "saved" && isUuid(result.itemId)) {
        const href = `/accidents/${result.itemId}`;
        showToast("Your incident is ready.", {
          label: "View the incident",
          primary: true,
          onClick: () => {
            hideToast();
            router.push(href);
          },
        });
        router.refresh();
      } else if (response.ok && result.status === "duplicate") {
        showToast(copy[kind].duplicate, undefined, "info");
      } else {
        showToast(
          typeof result.message === "string"
            ? result.message
            : copy[kind].failed,
          undefined,
          "error",
        );
      }
    } catch {
      showToast(copy[kind].unconfirmed, undefined, "error");
    } finally {
      active.current = false;
      setUploading(false);
    }
  }

  return (
    <DocumentUploadContext.Provider
      value={{ startUpload, startUrlImport, uploading }}
    >
      {children}
      <Toast
        toast={toast}
        variant="atlas"
        placement="bottom-right"
        onHold={holdToast}
      />
    </DocumentUploadContext.Provider>
  );
}
