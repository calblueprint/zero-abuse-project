"use client";

import type {
  IncidentDetail,
  IncidentRef,
  SourceDocument,
} from "@/lib/library/incidents";
import { useState } from "react";
import Link from "next/link";
import styled from "styled-components";
import { formatShortDate } from "@/app/(authenticated)/(approved)/admin/users/view";
import OpenSourceForm from "@/components/library/OpenSourceForm";
import { BookmarkIcon } from "@/components/library/styles";
import { describeIncident } from "@/lib/library/incidents";
import { sourceDomain } from "@/lib/library/rows";
import COLORS from "@/styles/colors";
import {
  AtlasDangerButton,
  AtlasPrimaryButton,
  AtlasTextButton,
} from "@/styles/controls";
import Chevron from "./Chevron";
import Panel from "./Panel";
import PriorityTag from "./PriorityTag";
import SourceDetails from "./SourceDetails";

export type IncidentTab = "overview" | "sources" | "patterns";

type Confirm = "remove-incident" | null;

// "Report, ncmec.org, published 12 Oct"
function documentLine(document: SourceDocument, nowIso: string) {
  const date = document.publishedAt ?? document.addedAt;
  return [
    document.docType,
    document.format === "pdf"
      ? "PDF"
      : sourceDomain(document.url, document.url),
    `${document.publishedAt ? "published" : "added"} ${formatShortDate(date, nowIso)}`,
  ]
    .filter(Boolean)
    .join(", ");
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

export default function IncidentPanel({
  incident,
  position,
  onStep,
  tab,
  onTabChange,
  documentId,
  onOpenDocument,
  evidenceUses,
  patternId,
  nowIso,
  isAdmin,
  busy,
  error,
  onClose,
  onRemoveFromPattern,
  onRemoveSource,
}: {
  incident: IncidentDetail;
  // Where this incident sits in the list behind the panel.
  position: { index: number; total: number };
  onStep: (delta: -1 | 1) => void;
  tab: IncidentTab;
  onTabChange: (tab: IncidentTab) => void;
  // The source open in the panel, if any.
  documentId: string | null;
  onOpenDocument: (id: string | null) => void;
  evidenceUses: Record<string, IncidentRef[]>;
  // The pattern page this panel opened from.
  patternId?: string;
  nowIso: string;
  isAdmin: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onRemoveFromPattern?: () => void;
  onRemoveSource: (document: SourceDocument) => void;
}) {
  const [confirm, setConfirm] = useState<Confirm>(null);
  // A confirm belongs to what was on screen when it was asked.
  const [confirmFor, setConfirmFor] = useState("");
  const viewKey = `${incident.id}:${documentId ?? ""}`;
  if (confirm && confirmFor !== viewKey) {
    setConfirm(null);
    setConfirmFor("");
  }
  const ask = (next: Confirm) => {
    setConfirm(next);
    setConfirmFor(viewKey);
  };

  const documentIndex = incident.sources.findIndex(
    source => source.id === documentId,
  );
  const document = documentIndex >= 0 ? incident.sources[documentIndex] : null;

  if (document) {
    return (
      <SourcePanel
        busy={busy}
        document={document}
        error={error}
        evidenceUses={evidenceUses}
        incident={incident}
        isAdmin={isAdmin}
        nowIso={nowIso}
        onBack={() => onOpenDocument(null)}
        onClose={onClose}
        onOpenDocument={onOpenDocument}
        onRemoveSource={onRemoveSource}
      />
    );
  }

  const tabs: { id: IncidentTab; label: string; count?: number }[] = [
    { id: "overview", label: "Overview" },
    { id: "sources", label: "Sources", count: incident.sources.length },
    { id: "patterns", label: "Patterns", count: incident.patterns.length },
  ];

  return (
    <Panel
      title={`Incident: ${incident.title}`}
      top={
        <>
          Incident
          <Counter>
            {position.index + 1} of {position.total}
          </Counter>
          <StepButtons
            index={position.index}
            total={position.total}
            noun="incident"
            onStep={onStep}
          />
        </>
      }
      actions={
        <>
          <PanelButton title="Coming soon" type="button">
            <BookmarkIcon filled={false} />
            Save to group
          </PanelButton>
          <PanelLink href={`/accidents/${incident.id}`}>Open page</PanelLink>
          <Divider />
        </>
      }
      footer={
        isAdmin && onRemoveFromPattern ? (
          confirm === "remove-incident" ? (
            <ConfirmRow
              question="Remove from this pattern?"
              busy={busy}
              onCancel={() => ask(null)}
              onConfirm={onRemoveFromPattern}
            />
          ) : (
            <DangerText onClick={() => ask("remove-incident")} type="button">
              Remove from this pattern
            </DangerText>
          )
        ) : undefined
      }
      onClose={onClose}
    >
      <Heading>{incident.title}</Heading>
      <Subtitle>{describeIncident(incident)}</Subtitle>
      <Tabs role="tablist" aria-label="Incident details">
        {tabs.map(item => (
          <Tab
            key={item.id}
            $selected={tab === item.id}
            aria-controls={`incident-tab-${item.id}`}
            aria-selected={tab === item.id}
            id={`incident-tab-button-${item.id}`}
            onClick={() => onTabChange(item.id)}
            role="tab"
            type="button"
          >
            {item.label}
            {item.count !== undefined && <span>{item.count}</span>}
          </Tab>
        ))}
      </Tabs>
      <TabBody
        aria-labelledby={`incident-tab-button-${tab}`}
        id={`incident-tab-${tab}`}
        role="tabpanel"
      >
        {tab === "overview" &&
          (incident.summary ? (
            <Summary>{incident.summary}</Summary>
          ) : (
            <Empty>No summary yet.</Empty>
          ))}
        {tab === "sources" && (
          <List>
            {incident.sources.map(source => (
              <li key={source.id}>
                <RowButton
                  onClick={() => onOpenDocument(source.id)}
                  type="button"
                >
                  <RowText>
                    <strong>
                      {source.title?.trim() ||
                        sourceDomain(source.url, source.url)}
                    </strong>
                    <small>{documentLine(source, nowIso)}</small>
                  </RowText>
                  {source.credibility && (
                    <RowMeta>{source.credibility} credibility</RowMeta>
                  )}
                  <Chevron direction="right" />
                </RowButton>
              </li>
            ))}
            {!incident.sources.length && <Empty>No sources yet.</Empty>}
          </List>
        )}
        {tab === "patterns" && (
          <List>
            {incident.patterns.map(pattern => (
              <li key={pattern.id}>
                <RowLink href={`/patterns/${pattern.id}`}>
                  <RowText>
                    <strong>{pattern.title}</strong>
                    <small>
                      {plural(pattern.incidentCount, "incident")}
                      {pattern.id === patternId && ", this pattern"}
                    </small>
                  </RowText>
                  <PriorityTag priority={pattern.priority} />
                </RowLink>
              </li>
            ))}
            {!incident.patterns.length && <Empty>Not in a pattern yet.</Empty>}
          </List>
        )}
      </TabBody>
      {error && <PanelError role="alert">{error}</PanelError>}
    </Panel>
  );
}

// A source opened from an incident: in the incident panel (with Back) or
// straight from the incident page.
export function SourcePanel({
  incident,
  document,
  onOpenDocument,
  onBack,
  evidenceUses,
  nowIso,
  isAdmin,
  busy,
  error,
  onClose,
  onRemoveSource,
}: {
  incident: IncidentDetail;
  document: SourceDocument;
  onOpenDocument: (id: string | null) => void;
  onBack?: () => void;
  evidenceUses: Record<string, IncidentRef[]>;
  nowIso: string;
  isAdmin: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onRemoveSource: (document: SourceDocument) => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const index = incident.sources.findIndex(source => source.id === document.id);
  const total = incident.sources.length;
  const canRemove = isAdmin && total > 1;

  return (
    <Panel
      title={`Source: ${document.title ?? sourceDomain(document.url, document.url)}`}
      top={
        onBack ? (
          <BackButton onClick={onBack} type="button">
            <Chevron direction="left" />
            Back to incident
          </BackButton>
        ) : (
          "Source"
        )
      }
      actions={
        <>
          <Counter>
            Source {index + 1} of {total}
          </Counter>
          <StepButtons
            index={index}
            total={total}
            noun="source"
            onStep={delta =>
              onOpenDocument(incident.sources[index + delta]?.id ?? null)
            }
          />
        </>
      }
      footer={
        confirming === document.id ? (
          <ConfirmRow
            question="Remove this source?"
            detail={`Evidence goes from ${plural(total, "source")} to ${total - 1}.`}
            busy={busy}
            onCancel={() => setConfirming(null)}
            onConfirm={() => onRemoveSource(document)}
          />
        ) : (
          <>
            {canRemove && (
              <DangerText
                onClick={() => setConfirming(document.id)}
                type="button"
              >
                Remove from this incident
              </DangerText>
            )}
            <Grow />
            <OpenSourceForm itemId={incident.id} documentId={document.id}>
              <AtlasPrimaryButton type="submit">Open source</AtlasPrimaryButton>
            </OpenSourceForm>
          </>
        )
      }
      onClose={onClose}
    >
      <SourceDetails
        document={document}
        incidentId={incident.id}
        nowIso={nowIso}
        uses={evidenceUses[document.url] ?? []}
      />
      {error && <PanelError role="alert">{error}</PanelError>}
    </Panel>
  );
}

function StepButtons({
  index,
  total,
  noun,
  onStep,
}: {
  index: number;
  total: number;
  noun: string;
  onStep: (delta: -1 | 1) => void;
}) {
  return (
    <>
      <IconButton
        aria-label={`Previous ${noun}`}
        disabled={index <= 0}
        onClick={() => onStep(-1)}
        type="button"
      >
        <Chevron direction="up" />
      </IconButton>
      <IconButton
        aria-label={`Next ${noun}`}
        disabled={index >= total - 1}
        onClick={() => onStep(1)}
        type="button"
      >
        <Chevron direction="down" />
      </IconButton>
    </>
  );
}

function ConfirmRow({
  question,
  detail,
  busy,
  onCancel,
  onConfirm,
}: {
  question: string;
  detail?: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <>
      <Question>
        {question}
        {detail && <small>{detail}</small>}
      </Question>
      <AtlasTextButton onClick={onCancel} type="button">
        Cancel
      </AtlasTextButton>
      <AtlasDangerButton
        aria-disabled={busy || undefined}
        onClick={() => !busy && onConfirm()}
        type="button"
      >
        Remove
      </AtlasDangerButton>
    </>
  );
}

const Counter = styled.span`
  color: ${COLORS.rdTextFaint};
  font-size: 13px;
  font-weight: 400;
  white-space: nowrap;
`;

const IconButton = styled.button`
  display: inline-flex;
  padding: 6px;
  border: 0;
  border-radius: 999px;
  background: none;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: ${COLORS.rdTintNeutral};
  }

  &:disabled {
    cursor: default;
    opacity: 0.35;
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
  }
`;

const BackButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 0;
  border-radius: 8px;
  background: ${COLORS.rdTintNeutral};
  color: ${COLORS.rdTextBody};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdBorder};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
  }
`;

const panelAction = `
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: ${COLORS.rdTextBody};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }
`;

const PanelButton = styled.button`
  ${panelAction}

  @media (max-width: 480px) {
    display: none;
  }
`;

const PanelLink = styled(Link)`
  ${panelAction}
`;

const Divider = styled.span`
  width: 1px;
  height: 16px;
  margin: 0 4px;
  background: ${COLORS.rdBorder};
`;

const Heading = styled.h2`
  color: ${COLORS.rdTextInk};
  font-size: 21px;
  font-weight: 500;
  line-height: normal;
  letter-spacing: -0.105px;
  overflow-wrap: anywhere;
`;

const Subtitle = styled.p`
  margin-top: 12px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13.5px;
`;

const Tabs = styled.div`
  display: flex;
  gap: 18px;
  margin-top: 18px;
  border-bottom: 1px solid ${COLORS.atlasMenuDivider};
`;

const Tab = styled.button<{ $selected: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: -1px;
  padding: 0 0 10px;
  border: 0;
  border-bottom: 2px solid
    ${({ $selected }) => ($selected ? COLORS.rdTextInk : "transparent")};
  background: none;
  color: ${({ $selected }) =>
    $selected ? COLORS.rdTextInk : COLORS.rdTextSubtle};
  font: inherit;
  font-size: 13.5px;
  font-weight: ${({ $selected }) => ($selected ? 500 : 400)};
  cursor: pointer;

  span {
    color: ${COLORS.rdTextFaint};
    font-size: 12.5px;
    font-weight: 400;
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const TabBody = styled.div`
  padding-top: 6px;
`;

const Summary = styled.p`
  padding-top: 18px;
  color: ${COLORS.rdTextBody};
  font-size: 14px;
  line-height: 22px;
  white-space: pre-line;
`;

const Empty = styled.p`
  padding: 18px 0;
  color: ${COLORS.rdTextSubtle};
  font-size: 13.5px;
`;

const List = styled.ul`
  list-style: none;

  li + li {
    border-top: 1px solid #f0f0f2;
  }
`;

const rowStyle = `
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
`;

const RowButton = styled.button`
  ${rowStyle}

  &:hover strong {
    text-decoration: underline;
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
  }
`;

const RowLink = styled(Link)`
  ${rowStyle}

  &:hover strong {
    text-decoration: underline;
  }
`;

const RowText = styled.span`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  min-width: 0;

  strong {
    overflow: hidden;
    color: ${COLORS.rdTextInk};
    font-size: 14px;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  small {
    color: ${COLORS.rdTextSubtle};
    font-size: 12.5px;
  }
`;

const RowMeta = styled.span`
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  white-space: nowrap;
`;

const DangerText = styled.button`
  padding: 0;
  border: 0;
  background: none;
  color: ${COLORS.atlasDangerText};
  font: inherit;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const Grow = styled.span`
  flex: 1;
`;

const Question = styled.p`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  color: ${COLORS.rdTextInk};
  font-size: 13.5px;
  font-weight: 500;

  small {
    color: ${COLORS.rdTextSubtle};
    font-size: 12.5px;
    font-weight: 400;
  }
`;

const PanelError = styled.p`
  margin-top: 14px;
  color: ${COLORS.atlasDangerText};
  font-size: 13px;
`;
