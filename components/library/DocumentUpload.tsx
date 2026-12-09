"use client";

import type { FormEvent } from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import styled from "styled-components";
import COLORS from "@/styles/colors";
import { atlasFieldBox, AtlasPrimaryButton } from "@/styles/controls";

export default function DocumentUpload() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (
      !(file instanceof File) ||
      !/\.pdf$/i.test(file.name) ||
      !file.size ||
      file.size > 4 * 1024 * 1024
    ) {
      setMessage("Choose a nonempty PDF no larger than 4 MiB.");
      return;
    }
    setBusy(true);
    setMessage(
      "Processing document. This can take a few minutes; keep this page open.",
    );
    try {
      const response = await fetch("/intelligence/upload", {
        method: "POST",
        body: data,
      });
      if (response.redirected)
        throw new Error(
          "Your access may have changed. Refresh the page and sign in again.",
        );
      const result = await response.json();
      setMessage(
        typeof result.message === "string"
          ? result.message
          : "Unable to import document. Please upload again.",
      );
      if (result.status === "saved" || result.status === "duplicate") {
        form.reset();
        router.refresh();
      }
    } catch {
      setMessage(
        "Unable to finish the upload. Refresh the page and try again; repeat uploads will not create duplicate items.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-busy={busy}>
      <Fields disabled={busy} aria-label="PDF details">
        <Field>
          PDF file
          <Input
            accept=".pdf,application/pdf"
            name="file"
            required
            type="file"
            data-autofocus
          />
        </Field>
        <Field>
          Original source URL (optional)
          <Input maxLength={2048} name="sourceUrl" type="url" />
        </Field>
        <Field>
          Publication date (optional)
          <Input name="publishedDate" type="date" />
        </Field>
        <Help>
          Scanned pages require OCR. The file and extracted text aren’t retained
          by this app.
        </Help>
        <Actions>
          <AtlasPrimaryButton type="submit">
            {busy ? "Processing…" : "Import PDF"}
          </AtlasPrimaryButton>
        </Actions>
      </Fields>
      <Status role="status">{message}</Status>
    </form>
  );
}

const Fields = styled.fieldset`
  display: grid;
  gap: 12px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
`;

const Field = styled.label`
  display: grid;
  gap: 5px;
  color: ${COLORS.rdTextInk};
  font-size: 13px;
  font-weight: 500;
`;

const Input = styled.input`
  ${atlasFieldBox}
  min-width: 0;
`;

const Help = styled.p`
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
`;

const Actions = styled.div`
  display: flex;
  justify-content: flex-end;
`;

const Status = styled(Help)`
  &:not(:empty) {
    margin-top: 8px;
  }
`;
