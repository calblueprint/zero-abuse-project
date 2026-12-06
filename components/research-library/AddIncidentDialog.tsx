"use client";

import type { DraftSource } from "@/lib/research-library/create";
import type { DragEvent } from "react";
import { useRef, useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import LinkIcon from "@/assets/icons/research-library/create/link.svg";
import PdfIcon from "@/assets/icons/research-library/create/pdf.svg";
import RemoveIcon from "@/assets/icons/research-library/create/remove.svg";
import UploadIcon from "@/assets/icons/research-library/create/upload.svg";
import {
  displayUrl,
  formatFileSize,
  linkSource,
  parseSourceUrl,
  pdfProblem,
} from "@/lib/research-library/create";
import COLORS from "@/styles/colors";
import CreateDialog, {
  CancelButton,
  FieldLabel,
  FooterActions,
  LabelHint,
  SubmitButton,
  TextInput,
} from "./CreateDialog";

type Mode = "pdf" | "link";

/**
 * "Add incident" (Figma 3.4): an incident starts from sources (links or
 * PDFs) that report on one event.
 *
 * TODO(backend): Read the sources (show "Reading" until done) and draft the
 * title from them; upload the PDFs. For now sources are listed as Ready and
 * the title is typed by hand. PDFs never leave the browser.
 */
export default function AddIncidentDialog({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (input: { title: string; sources: DraftSource[] }) => void;
}) {
  const [mode, setMode] = useState<Mode>("link");
  const [sources, setSources] = useState<DraftSource[]>([]);
  const [link, setLink] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [title, setTitle] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const canCreate = sources.length > 0 && title.trim().length > 0;

  const close = () => {
    setMode("link");
    setSources([]);
    setLink("");
    setProblems([]);
    setTitle("");
    onClose();
  };

  const addLink = () => {
    const url = parseSourceUrl(link);
    if (!url) {
      setProblems(["Enter a full web address, like ncmec.org/report."]);
      return;
    }
    if (
      sources.some(
        source => source.kind === "link" && source.url === url.toString(),
      )
    ) {
      setProblems(["That link is already added."]);
      return;
    }
    setSources(current => [...current, linkSource(crypto.randomUUID(), url)]);
    setLink("");
    setProblems([]);
  };

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const issues: string[] = [];
    const added: DraftSource[] = [];
    for (const file of Array.from(files)) {
      const problem = pdfProblem(file);
      if (problem) issues.push(problem);
      else if (
        sources.some(
          s => s.kind === "pdf" && s.name === file.name && s.size === file.size,
        )
      ) {
        issues.push(`${file.name} is already added.`);
      } else {
        added.push({
          kind: "pdf",
          id: crypto.randomUUID(),
          name: file.name,
          size: file.size,
        });
      }
    }
    setSources(current => [...current, ...added]);
    setProblems(issues);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  };

  return (
    <CreateDialog
      open={open}
      onClose={close}
      onSubmit={() => {
        if (!canCreate) return;
        onCreate({ title: title.trim(), sources });
        close();
      }}
      title="Add incident"
      description="Add sources that report on one incident or event. We read them and draft the incident for you to review."
      footer={
        <>
          <Note>
            We check sources for corroboration after you create the incident.
          </Note>
          <FooterActions>
            <CancelButton type="button" onClick={close}>
              Cancel
            </CancelButton>
            <SubmitButton type="submit" disabled={!canCreate}>
              Create incident
            </SubmitButton>
          </FooterActions>
        </>
      }
    >
      <Modes role="tablist" aria-label="Source type">
        {(
          [
            ["pdf", "Upload PDF"],
            ["link", "Add link"],
          ] as const
        ).map(([value, label]) => (
          <ModeButton
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            $active={mode === value}
            onClick={() => {
              setMode(value);
              setProblems([]);
            }}
          >
            {label}
          </ModeButton>
        ))}
      </Modes>

      {mode === "link" ? (
        <LinkRow>
          <LinkField>
            <Image src={LinkIcon} alt="" width={18} height={18} />
            <LinkInput
              type="text"
              inputMode="url"
              value={link}
              placeholder="Paste a URL, such as a news article or report"
              aria-label="Source link"
              data-autofocus
              onChange={event => setLink(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addLink();
                }
              }}
            />
          </LinkField>
          <AddButton type="button" onClick={addLink} disabled={!link.trim()}>
            Add
          </AddButton>
        </LinkRow>
      ) : (
        <DropZone
          $dragging={dragging}
          onDragOver={event => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <DropTitle>Drag and drop or select files</DropTitle>
          <DropHint>PDF, up to 25 MB each</DropHint>
          <SelectFiles type="button" onClick={() => fileInput.current?.click()}>
            <Image src={UploadIcon} alt="" width={16} height={16} />
            Select files
          </SelectFiles>
          <HiddenInput
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            tabIndex={-1}
            onChange={event => {
              addFiles(event.target.files);
              event.target.value = "";
            }}
          />
        </DropZone>
      )}
      {problems.length > 0 && (
        <Problems role="alert">
          {problems.map(problem => (
            <li key={problem}>{problem}</li>
          ))}
        </Problems>
      )}

      {sources.length > 0 && (
        <section aria-label="Sources added">
          <SourcesHeader>
            Sources added <Muted>{sources.length}</Muted>
          </SourcesHeader>
          <SourceList>
            {sources.map(source => (
              <SourceRow key={source.id}>
                <Image
                  src={source.kind === "link" ? LinkIcon : PdfIcon}
                  alt=""
                  width={18}
                  height={18}
                />
                <SourceText>
                  <SourceName>
                    {source.kind === "link"
                      ? displayUrl(new URL(source.url))
                      : source.name}
                  </SourceName>
                  <SourceMeta>
                    {source.kind === "link"
                      ? `Link · ${source.domain}`
                      : `PDF · ${formatFileSize(source.size)}`}
                  </SourceMeta>
                </SourceText>
                <Status>Ready</Status>
                <RemoveButton
                  type="button"
                  aria-label={`Remove ${source.kind === "link" ? source.domain : source.name}`}
                  onClick={() =>
                    setSources(current =>
                      current.filter(s => s.id !== source.id),
                    )
                  }
                >
                  <Image src={RemoveIcon} alt="" width={14} height={14} />
                </RemoveButton>
              </SourceRow>
            ))}
          </SourceList>
        </section>
      )}

      <FieldLabel>
        <span>
          Incident title
          {/* TODO(backend): "Drafted from your sources" once they're read. */}
          <LabelHint>Type a short title for now</LabelHint>
        </span>
        <TextInput
          value={title}
          maxLength={200}
          required
          onChange={event => setTitle(event.target.value)}
        />
      </FieldLabel>
    </CreateDialog>
  );
}

const Modes = styled.div`
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: 16px;
  background: ${COLORS.rdTintNeutral};
`;

const ModeButton = styled.button<{ $active: boolean }>`
  flex: 1;
  height: 36px;
  border: none;
  border-radius: 999px;
  background: ${({ $active }) => ($active ? COLORS.surface : "transparent")};
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 14px;
  font-weight: ${({ $active }) => ($active ? 500 : 400)};
  line-height: 20px;
  cursor: pointer;
`;

const LinkRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const LinkField = styled.label`
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
  height: 44px;
  padding: 0 14px;
  border: 1px solid ${COLORS.rdBorderStrong};
  border-radius: 8px;
  background: ${COLORS.surface};

  &:focus-within {
    border-color: ${COLORS.rdFocusBorder};
    box-shadow: 0 0 0 3px rgba(29, 91, 216, 0.14);
  }
`;

const LinkInput = styled.input`
  flex: 1;
  min-width: 0;
  padding: 0;
  border: none;
  outline: none;
  background: none;
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 14px;
  line-height: 20px;

  &::placeholder {
    color: ${COLORS.rdTextMuted};
  }
`;

const AddButton = styled.button`
  flex: none;
  padding: 10px 18px;
  border: 1px solid ${COLORS.rdBorderStrong};
  border-radius: 999px;
  background: ${COLORS.surface};
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

const DropZone = styled.div<{ $dragging: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 28px 24px;
  border: 1px dashed
    ${({ $dragging }) => ($dragging ? COLORS.rdAccent : COLORS.rdBorderStrong)};
  border-radius: 16px;
  background: ${({ $dragging }) =>
    $dragging ? COLORS.rdAccentTint : COLORS.rdTintNeutral};
`;

const DropTitle = styled.p`
  margin: 0;
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
`;

const DropHint = styled.p`
  margin: 0;
  color: ${COLORS.rdTextMuted};
  font-size: 13px;
  line-height: 18px;
`;

const SelectFiles = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  margin-top: 12px;
  padding: 4px 10px;
  border: none;
  border-radius: 8px;
  background: ${COLORS.rdTintNeutral};
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 20px;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdBorder};
  }
`;

const HiddenInput = styled.input`
  display: none;
`;

const Problems = styled.ul`
  margin: -8px 0 0;
  padding: 0;
  list-style: none;
  color: ${COLORS.rdDangerText};
  font-size: 13px;
  line-height: 18px;
`;

const SourcesHeader = styled.p`
  display: flex;
  gap: 6px;
  margin: 0;
  padding-bottom: 8px;
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
`;

const Muted = styled.span`
  color: ${COLORS.rdTextMuted};
  font-weight: 400;
`;

const SourceList = styled.ul`
  margin: 0;
  padding: 0;
  border-top: 1px solid ${COLORS.rdCardDivider};
  list-style: none;
`;

const SourceRow = styled.li`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid ${COLORS.rdCardDivider};
`;

const SourceText = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

const SourceName = styled.span`
  overflow: hidden;
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const SourceMeta = styled.span`
  color: ${COLORS.rdTextMuted};
  font-size: 13px;
  line-height: 18px;
`;

const Status = styled.span`
  flex: none;
  color: ${COLORS.rdTextSecondary};
  font-size: 13px;
  line-height: 18px;
`;

const RemoveButton = styled.button`
  display: flex;
  flex: none;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
`;

const Note = styled.p`
  margin: 0;
  color: ${COLORS.rdTextMuted};
  font-size: 13px;
  line-height: 18px;
`;
