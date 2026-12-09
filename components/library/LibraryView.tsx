"use client";

import type {
  IntelligenceFilters,
  LibraryFilters,
} from "@/lib/library/filters";
import type { LibraryRow, LibrarySection } from "@/lib/library/rows";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styled from "styled-components";
import Modal from "@/components/Modal";
import MoreMenu from "@/components/research/MoreMenu";
import COLORS from "@/styles/colors";
import { SoftButton } from "@/styles/controls";
import { onest } from "@/styles/fonts";
import DocumentUpload from "./DocumentUpload";
import { useDocumentUpload } from "./DocumentUploadProvider";
import LibraryPanel from "./LibraryPanel";
import UrlImport from "./UrlImport";

const views = [
  { value: "patterns", label: "Patterns" },
  { value: "incidents", label: "Incidents" },
] as const;

function libraryHref(view: LibrarySection, search = "") {
  const params = new URLSearchParams();
  if (view === "incidents") params.set("view", "items");
  if (search) params.set("q", search);
  return params.size ? `/library?${params}` : "/library";
}

export default function LibraryView({
  view,
  totals,
  rows,
  newPatternsOnly,
  canUploadPdf = false,
  initialSearch,
  initialSort,
  initialFilters,
  now,
}: {
  view: LibrarySection;
  totals: Record<LibrarySection, number>;
  rows: LibraryRow[];
  newPatternsOnly?: boolean;
  canUploadPdf?: boolean;
  initialSearch: string;
  initialSort: IntelligenceFilters["sort"];
  initialFilters: LibraryFilters;
  now: string;
}) {
  const router = useRouter();
  const [pdfOpen, setPdfOpen] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const { uploading } = useDocumentUpload();

  return (
    <Root className={onest.className}>
      <Header>
        <Eyebrow>Research library</Eyebrow>
        <HeadingRow>
          <ViewSwitch as="nav" aria-label="Library view">
            {views.map(option => (
              <ViewButton
                key={option.value}
                href={libraryHref(option.value)}
                aria-current={option.value === view ? "page" : undefined}
                $active={option.value === view}
              >
                <ViewLabel>{option.label}</ViewLabel>
                <ViewCount>{totals[option.value]}</ViewCount>
              </ViewButton>
            ))}
          </ViewSwitch>
          {view === "incidents" ? (
            <MoreMenu
              label="New incident"
              items={[
                {
                  label: "Via URL",
                  disabled: !canUploadPdf || uploading,
                  hint: !canUploadPdf
                    ? "Unavailable"
                    : uploading
                      ? "Processing…"
                      : undefined,
                  onSelect: () => setUrlOpen(true),
                },
                {
                  label: "Via PDF",
                  disabled: !canUploadPdf || uploading,
                  hint: !canUploadPdf
                    ? "Unavailable"
                    : uploading
                      ? "Processing…"
                      : undefined,
                  onSelect: () => setPdfOpen(true),
                },
              ]}
              renderTrigger={props => (
                <CreateButton {...props}>
                  <span aria-hidden="true">+</span>
                  New incident
                </CreateButton>
              )}
            />
          ) : (
            <CreateButton type="button" disabled>
              <span aria-hidden="true">+</span>
              New pattern
            </CreateButton>
          )}
        </HeadingRow>
      </Header>
      {view === "incidents" && canUploadPdf && (
        <Modal
          open={pdfOpen}
          onClose={() => setPdfOpen(false)}
          title="Import an incident via PDF"
          description="Upload a text-based PDF up to 4 MiB. Extracted text is sent to the configured model provider."
        >
          <DocumentUpload onStart={() => setPdfOpen(false)} />
        </Modal>
      )}
      {view === "incidents" && canUploadPdf && (
        <Modal
          open={urlOpen}
          onClose={() => setUrlOpen(false)}
          title="Import an incident via URL"
          description="Import one public article. Its text is sent to the configured model provider."
        >
          <UrlImport onStart={() => setUrlOpen(false)} />
        </Modal>
      )}
      {newPatternsOnly && <Link href="/library">Back to all patterns</Link>}
      <LibraryPanel
        view={view}
        rows={rows}
        initialFilters={initialFilters}
        initialSearch={initialSearch}
        initialSort={initialSort}
        onSearchOtherView={query =>
          router.push(
            libraryHref(view === "patterns" ? "incidents" : "patterns", query),
          )
        }
        now={now}
      />
    </Root>
  );
}

const Root = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
  padding: 72px 60px 48px;
  color: ${COLORS.rdTextInk};

  @media (max-width: 900px) {
    padding: 40px 20px 32px;
  }
`;

const Header = styled.header`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const Eyebrow = styled.h1`
  margin: 0;
  color: ${COLORS.rdTextSubtle};
  font-size: 14px;
  font-weight: 500;
  line-height: normal;
`;

const HeadingRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 28px;
`;

const CreateButton = styled(SoftButton)`
  gap: 6px;
  padding: 3px 9px;
  border-radius: 8px;
  background: ${COLORS.rdActionTint};
  color: ${COLORS.rdActionText};
  font-size: 12.5px;

  > span:first-child {
    font-size: 16px;
  }

  &[aria-expanded="true"] {
    outline: 1px solid ${COLORS.rdActionText};
  }
`;

const ViewSwitch = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 28px;
`;

const ViewButton = styled(Link)<{ $active: boolean }>`
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 0;
  border: none;
  background: none;
  color: ${({ $active }) => ($active ? COLORS.rdTextInk : COLORS.rdTextFaint)};
  font: inherit;
  font-weight: 500;
  line-height: normal;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;

  > span:last-child {
    color: ${({ $active }) =>
      $active ? COLORS.rdTextSubtle : COLORS.rdTextDisabled};
  }

  &:hover:not([aria-current="page"]) {
    color: ${COLORS.rdTextSubtle};
  }
`;

const ViewLabel = styled.span`
  font-size: 34px;
  letter-spacing: -0.51px;
`;

const ViewCount = styled.span`
  font-size: 15px;
`;
