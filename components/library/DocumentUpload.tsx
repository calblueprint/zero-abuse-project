"use client";

import type { FormEvent } from "react";
import { useState } from "react";
import styled from "styled-components";
import COLORS from "@/styles/colors";
import { atlasFieldBox, AtlasPrimaryButton } from "@/styles/controls";
import { useDocumentUpload } from "./DocumentUploadProvider";

export default function DocumentUpload({ onStart }: { onStart: () => void }) {
  const { startUpload, uploading } = useDocumentUpload();
  const [message, setMessage] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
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
    if (startUpload(data)) {
      onStart();
    } else {
      setMessage("A PDF upload is already in progress in this tab.");
    }
  }

  return (
    <form onSubmit={submit}>
      <Fields disabled={uploading} aria-label="PDF details">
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
          Scanned pages require OCR. The file and extracted text aren’t retained
          by this app.
        </Help>
        <Actions>
          <AtlasPrimaryButton type="submit">Create incident</AtlasPrimaryButton>
        </Actions>
      </Fields>
      <Status role="status">{message}</Status>
    </form>
  );
}

export const Fields = styled.fieldset`
  display: grid;
  gap: 12px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
`;

export const Field = styled.label`
  display: grid;
  gap: 5px;
  color: ${COLORS.rdTextInk};
  font-size: 13px;
  font-weight: 500;
`;

export const Input = styled.input`
  ${atlasFieldBox}
  min-width: 0;
`;

export const Help = styled.p`
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
`;

export const Actions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
`;

export const VisibilityOption = styled.label`
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 10px;
  border-radius: 8px;
  background: ${COLORS.rdTintNeutral};
  font-size: 13px;
  cursor: pointer;

  input {
    accent-color: ${COLORS.rdActionText};
  }

  strong {
    display: block;
    margin-bottom: 2px;
    font-weight: 600;
  }
`;

export const Status = styled(Help)`
  &:not(:empty) {
    margin-top: 8px;
  }
`;
