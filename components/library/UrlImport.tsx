"use client";

import type { FormEvent } from "react";
import { useState } from "react";
import { AtlasPrimaryButton } from "@/styles/controls";
import {
  Actions,
  Field,
  Fields,
  Help,
  Input,
  Status,
  VisibilityOption,
} from "./DocumentUpload";
import { useDocumentUpload } from "./DocumentUploadProvider";

export default function UrlImport({ onStart }: { onStart: () => void }) {
  const { startUrlImport, uploading } = useDocumentUpload();
  const [message, setMessage] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const url = String(data.get("url") ?? "").trim();
    let parsed: URL | null = null;
    try {
      parsed = new URL(url);
    } catch {}
    if (
      !parsed ||
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      url.length > 2048
    ) {
      setMessage("Enter an HTTP or HTTPS article URL.");
      return;
    }
    if (startUrlImport({ url, adminOnly: data.get("adminOnly") === "true" })) {
      onStart();
    } else {
      setMessage("An import is already in progress in this tab.");
    }
  }

  return (
    <form onSubmit={submit}>
      <Fields disabled={uploading} aria-label="Article details">
        <Field>
          Article URL
          <Input
            maxLength={2048}
            name="url"
            placeholder="https://"
            required
            type="url"
            data-autofocus
          />
        </Field>
        <VisibilityOption>
          <input type="checkbox" name="adminOnly" value="true" />
          <span>
            <strong>ZAP only (admins only)</strong>
            <Help as="span">
              Only approved admins can find or open this incident.
            </Help>
          </span>
        </VisibilityOption>
        <Help>
          Imports this one public page only; links on it aren’t followed. Pages
          behind a login or paywall can’t be read.
        </Help>
        <Actions>
          <AtlasPrimaryButton type="submit">Create incident</AtlasPrimaryButton>
        </Actions>
      </Fields>
      <Status role="status">{message}</Status>
    </form>
  );
}
