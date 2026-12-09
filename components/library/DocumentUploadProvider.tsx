"use client";

import type { ReactNode } from "react";
import { createContext, useContext, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Toast, { useToast } from "@/components/Toast";
import { isUuid } from "@/lib/validation/uuid";

const DocumentUploadContext = createContext<{
  startUpload: (data: FormData) => boolean;
  uploading: boolean;
} | null>(null);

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

  function startUpload(data: FormData) {
    if (active.current) return false;
    active.current = true;
    setUploading(true);
    showToast(
      "Uploading PDF. We’ll notify you here when it’s ready. Keep this tab open.",
      undefined,
      "info",
    );
    void finishUpload(data);
    return true;
  }

  async function finishUpload(data: FormData) {
    try {
      const response = await fetch("/intelligence/upload", {
        method: "POST",
        body: data,
      });
      if (response.redirected) {
        showToast(
          "Your session changed. Sign in and upload the PDF again.",
          undefined,
          "error",
        );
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
        showToast(
          "This document is already in the Library.",
          undefined,
          "info",
        );
      } else {
        showToast(
          typeof result.message === "string"
            ? result.message
            : "Couldn’t create the incident. Try uploading again.",
          undefined,
          "error",
        );
      }
    } catch {
      showToast(
        "Couldn’t confirm the upload. Try again; repeat uploads won’t create duplicates.",
        undefined,
        "error",
      );
    } finally {
      active.current = false;
      setUploading(false);
    }
  }

  return (
    <DocumentUploadContext.Provider value={{ startUpload, uploading }}>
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
