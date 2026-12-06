"use client";

import type { MoreMenuItem } from "@/components/research/MoreMenu";
import type {
  IncidentDetail,
  IncidentRef,
  SourceDocument,
} from "@/lib/library/incidents";
import type { SubmitEvent } from "react";
import { useEffect, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import styled, { css } from "styled-components";
import {
  addIncidentSource,
  findPatterns,
  recordAccidentVisit,
  removeIncidentSource,
  setIncidentPatterns,
  updateIncident,
} from "@/app/(authenticated)/(approved)/accidents/[itemId]/actions";
import { formatTimeAgo } from "@/app/(authenticated)/(approved)/admin/sources/view";
import {
  formatLongDate,
  formatShortDate,
} from "@/app/(authenticated)/(approved)/admin/users/view";
import EditIcon from "@/assets/icons/edit.svg";
import { SmallInput, TextArea, TitleInput } from "@/components/edit/fields";
import SaveBar from "@/components/edit/SaveBar";
import { BookmarkIcon } from "@/components/library/styles";
import ChecklistPopover from "@/components/research/ChecklistPopover";
import { SourcePanel } from "@/components/research/IncidentPanel";
import MoreMenu from "@/components/research/MoreMenu";
import PriorityTag from "@/components/research/PriorityTag";
import SourceIcon from "@/components/research/SourceIcon";
import {
  Breadcrumb,
  ColumnLabels,
  EditButton,
  Facts,
  HeaderActions,
  HeaderButton,
  Page,
  SectionHeading,
  Space,
  Title,
  TitleBlock,
  TitleRow,
} from "@/components/research/styles";
import SelectMenu from "@/components/SelectMenu";
import Toast, { useToast } from "@/components/Toast";
import useEditMode from "@/lib/hooks/useEditMode";
import {
  describeIncident,
  evidenceLabel,
  formatIncidentType,
} from "@/lib/library/incidents";
import { sourceDomain } from "@/lib/library/rows";
import INTELLIGENCE_TAXONOMY from "@/lib/library/taxonomy";
import COLORS from "@/styles/colors";
import { atlasFieldBox } from "@/styles/controls";

const COMING_SOON = "Coming soon";
// Past this many sources, the rest fold into a "N more" card.
const MAX_CARDS = 6;
const SHOWN_WHEN_FOLDED = 5;

const ago = (iso: string | null, nowIso: string) => {
  if (!iso) return null;
  const relative = formatTimeAgo(iso, Date.parse(nowIso));
  return relative
    ? relative.replace(/^Just/, "just")
    : formatShortDate(iso, nowIso);
};

// "Report, 12 Oct"
const cardLine = (document: SourceDocument, nowIso: string) =>
  [
    document.docType,
    document.publishedAt && formatShortDate(document.publishedAt, nowIso),
  ]
    .filter(Boolean)
    .join(", ");

export default function AccidentView({
  incident,
  evidenceUses,
  isAdmin,
  now,
}: {
  incident: IncidentDetail;
  evidenceUses: Record<string, IncidentRef[]>;
  isAdmin: boolean;
  now: string;
}) {
  const searchParams = useSearchParams();
  const { toast, showToast, holdToast } = useToast();
  const [isPending, startTransition] = useTransition();
  const edit = useEditMode({
    initial: {
      title: incident.title,
      summary: incident.summary,
      type: incident.typeValue ?? "",
      date: incident.publishedAt?.slice(0, 10) ?? "",
    },
    labels: { title: "title", summary: "summary", type: "type", date: "date" },
    fallbackHref: `/accidents/${incident.id}`,
    onSave: async changes => {
      const result = await updateIncident(incident.id, changes);
      if (result.ok) showToast("Changes saved");
      return result;
    },
  });
  // Older incidents can carry a type that isn't in the taxonomy anymore.
  const typeOptions = [
    ...new Set([
      ...INTELLIGENCE_TAXONOMY.intelTypes,
      ...(incident.typeValue ? [incident.typeValue] : []),
    ]),
  ].map(value => ({ value, label: formatIncidentType(value) ?? value }));
  const [panelError, setPanelError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  // The link being read, shown as a card until the page refreshes.
  const [reading, setReading] = useState<string | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void recordAccidentVisit(incident.id).catch(error =>
      console.error("Unable to record incident visit", error),
    );
  }, [incident.id]);

  useEffect(() => {
    if (adding) linkRef.current?.focus();
  }, [adding]);

  const documentId = searchParams.get("source");
  const document =
    incident.sources.find(source => source.id === documentId) ?? null;

  // ?source= is set with the history API, like the pattern page's panel.
  const setSourceParam = (id: string | null) => {
    const params = new URLSearchParams(window.location.search);
    if (id) params.set("source", id);
    else params.delete("source");
    const query = params.toString();
    const url = `${window.location.pathname}${query ? `?${query}` : ""}`;
    if (id && !documentId) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  };

  const openSource = (id: string) => {
    setPanelError(null);
    setSourceParam(id);
  };

  const closePanel = () => {
    const id = documentId;
    setSourceParam(null);
    setTimeout(() =>
      window.document
        .querySelector<HTMLElement>(`[data-source-id="${id}"]`)
        ?.focus(),
    );
  };

  // The open source was removed (here or elsewhere).
  useEffect(() => {
    if (!documentId || document || isPending) return;
    const params = new URLSearchParams(window.location.search);
    params.delete("source");
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`,
    );
  }, [documentId, document, isPending]);

  const addSource = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = link.trim();
    if (!value) return;
    setAddError(null);
    setReading(value);
    startTransition(async () => {
      const result = await addIncidentSource(incident.id, value);
      setReading(null);
      if (!result.ok) {
        setAddError(result.message);
        return;
      }
      setLink("");
      setAdding(false);
      showToast("Source added");
    });
  };

  const removeSource = (source: SourceDocument) =>
    startTransition(async () => {
      setPanelError(null);
      const result = await removeIncidentSource(source.id);
      if (!result.ok) {
        setPanelError(result.message);
        return;
      }
      const index = incident.sources.findIndex(item => item.id === source.id);
      const next =
        incident.sources[index + 1] ?? incident.sources[index - 1] ?? null;
      setSourceParam(next?.id ?? null);
      showToast("Source removed");
    });

  const changePatterns = (add: string[], remove: string[]) =>
    startTransition(async () => {
      const result = await setIncidentPatterns(incident.id, add, remove);
      if (!result.ok) {
        showToast(result.message);
        return;
      }
      showToast(
        add.length && !remove.length
          ? `Added to ${add.length === 1 ? "1 pattern" : `${add.length} patterns`}`
          : "Patterns updated",
      );
    });

  const copyLink = () => {
    const url = `${window.location.origin}/accidents/${incident.id}`;
    navigator.clipboard.writeText(url).then(
      () => showToast("Link copied"),
      () => showToast("Couldn't copy the link"),
    );
  };

  const menuItems: MoreMenuItem[] = [
    { label: "Copy link", shortcut: "L", onSelect: copyLink },
    {
      label: "Add to brief",

      shortcut: "B",
      hint: COMING_SOON,
      onSelect: () => {},
    },
  ];

  const sources = incident.sources;
  const folded = sources.length > MAX_CARDS;
  const shown = folded ? sources.slice(0, SHOWN_WHEN_FOLDED) : sources;
  const hidden = folded ? sources.slice(SHOWN_WHEN_FOLDED) : [];
  const compact = shown.length + (folded ? 1 : 0) > 3;

  const facts: [string, string][] = [
    ["Type", incident.type ?? "—"],
    ["Location", incident.location ?? "—"],
    ["Date", incident.publishedAt ? formatLongDate(incident.publishedAt) : "—"],
    ["Evidence", evidenceLabel(sources.length)],
  ];

  return (
    <Page aria-labelledby="incident-title">
      <Breadcrumb aria-label="Breadcrumb">
        <Link href="/library">Research library</Link>
        <span aria-hidden="true">/</span>
        <Link href="/library?view=items">Incidents</Link>
      </Breadcrumb>
      <TitleRow>
        <TitleBlock>
          {edit.editing ? (
            <TitleInput
              autoFocus
              aria-label="Title"
              id="incident-title"
              maxLength={500}
              {...edit.field("title")}
            />
          ) : (
            <Title id="incident-title">{incident.title}</Title>
          )}
          <Subtitle>
            {describeIncident(incident)}
            {incident.updatedAt && (
              <span>Updated {ago(incident.updatedAt, now)}</span>
            )}
          </Subtitle>
        </TitleBlock>
        <HeaderActions>
          <HeaderButton
            aria-label="Save to group"
            title={COMING_SOON}
            type="button"
          >
            <BookmarkIcon filled={false} />
            <span>Save to group</span>
          </HeaderButton>
          {isAdmin && (
            <EditButton
              $active={edit.editing}
              aria-label="Edit"
              aria-pressed={edit.editing}
              onClick={edit.editing ? edit.cancel : edit.start}
              type="button"
            >
              <Image src={EditIcon} alt="" width={16} height={16} />
              <span>Edit</span>
            </EditButton>
          )}
          <MoreMenu
            busy={isPending}
            items={menuItems}
            label="More incident actions"
          />
        </HeaderActions>
      </TitleRow>
      <Space $height={28} />
      <section aria-label="Sources">
        <Cards>
          {shown.map(source => (
            <SourceCard
              key={source.id}
              $compact={compact}
              $selected={source.id === documentId}
              aria-current={source.id === documentId || undefined}
              data-source-id={source.id}
              onClick={() => openSource(source.id)}
              type="button"
            >
              <Site>
                <SourceIcon
                  domain={sourceDomain(source.url, source.url)}
                  name={source.publisher}
                />
                {source.format === "pdf"
                  ? "PDF"
                  : sourceDomain(source.url, source.url)}
              </Site>
              <CardTitle $compact={compact}>
                {source.title?.trim() || sourceDomain(source.url, source.url)}
              </CardTitle>
              <CardMeta>{cardLine(source, now) || "Source"}</CardMeta>
            </SourceCard>
          ))}
          {reading && (
            <SourceCard as="div" $compact={compact} aria-live="polite">
              <Site>
                <SourceIcon domain={sourceDomain(reading, reading)} />
                <Truncate>{reading}</Truncate>
              </Site>
              <CardTitle $compact={compact} $reading>
                Adding…
              </CardTitle>
            </SourceCard>
          )}
          {folded && (
            <MoreCard
              aria-label={`${hidden.length} more sources`}
              onClick={() => openSource(hidden[0].id)}
              type="button"
            >
              <Stack aria-hidden="true">
                {hidden.slice(0, 3).map(source => (
                  <SourceIcon
                    key={source.id}
                    domain={sourceDomain(source.url, source.url)}
                    name={source.publisher}
                  />
                ))}
              </Stack>
              {hidden.length} more
            </MoreCard>
          )}
          {isAdmin && (
            <AddCard
              aria-expanded={adding}
              onClick={() => {
                setAdding(current => !current);
                setAddError(null);
              }}
              type="button"
            >
              + Add source
            </AddCard>
          )}
          {!sources.length && !reading && (
            <NoSources>No sources yet.</NoSources>
          )}
        </Cards>
        {adding && (
          <AddForm noValidate onSubmit={addSource}>
            <LinkField
              ref={linkRef}
              aria-describedby={addError ? "add-source-error" : undefined}
              aria-invalid={Boolean(addError)}
              aria-label="Source link"
              disabled={isPending && Boolean(reading)}
              inputMode="url"
              onChange={event => setLink(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Escape") {
                  setAdding(false);
                  setAddError(null);
                }
              }}
              placeholder="Paste a link"
              type="url"
              value={link}
            />
            <UploadButton title={COMING_SOON} type="button">
              Upload PDF
            </UploadButton>
            {addError && (
              <AddError id="add-source-error" role="alert">
                {addError}
              </AddError>
            )}
          </AddForm>
        )}
      </section>
      <Space $height={24} />
      {edit.editing ? (
        <TextArea
          aria-label="Summary"
          maxLength={10000}
          {...edit.field("summary")}
        />
      ) : incident.summary ? (
        <Summary>{incident.summary}</Summary>
      ) : (
        <Muted>No summary yet.</Muted>
      )}
      <Space $height={28} />
      <Facts>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt id={`incident-fact-${label.toLowerCase()}`}>{label}</dt>
            <dd>
              {edit.editing && label === "Type" ? (
                <SelectMenu
                  aria-labelledby="incident-fact-type"
                  onChange={type => edit.set("type", type)}
                  options={typeOptions}
                  value={edit.draft.type}
                  variant="atlas-field"
                />
              ) : edit.editing && label === "Date" ? (
                <SmallInput
                  aria-labelledby="incident-fact-date"
                  type="date"
                  {...edit.field("date")}
                />
              ) : (
                value
              )}
            </dd>
          </div>
        ))}
      </Facts>
      <Space $height={44} />
      <section aria-labelledby="patterns-heading">
        <ColumnLabels>
          <SectionHeading id="patterns-heading">
            Patterns <span>{incident.patterns.length}</span>
          </SectionHeading>
          <Column $width={150} $hideBelow={700} aria-hidden="true">
            Priority
          </Column>
          <Column $width={120} $hideBelow={900} aria-hidden="true">
            Incidents
          </Column>
          <Column $width={110} $align="right" aria-hidden="true">
            Updated
          </Column>
        </ColumnLabels>
        {incident.patterns.length ? (
          <Rows>
            {incident.patterns.map(pattern => (
              <li key={pattern.id}>
                <PatternLink href={`/patterns/${pattern.id}`}>
                  <PatternText>
                    <strong>{pattern.title}</strong>
                    {pattern.emergedAt && (
                      <small>
                        Surfaced {formatShortDate(pattern.emergedAt, now)}
                      </small>
                    )}
                  </PatternText>
                  <Column $width={150} $hideBelow={700}>
                    <PriorityTag priority={pattern.priority} />
                  </Column>
                  <Column $width={120} $hideBelow={900}>
                    {pattern.incidentCount}{" "}
                    {pattern.incidentCount === 1 ? "incident" : "incidents"}
                  </Column>
                  <Column $width={110} $align="right" $muted>
                    {ago(pattern.updatedAt, now) ?? "—"}
                  </Column>
                </PatternLink>
              </li>
            ))}
          </Rows>
        ) : (
          <Empty>
            <strong>Not in a pattern yet</strong>
            <span>Add it to a pattern when it fits an emerging trend.</span>
          </Empty>
        )}
        {isAdmin && (
          <ChecklistPopover
            busy={isPending}
            checkedIds={incident.patterns.map(pattern => pattern.id)}
            newLabel="New pattern"
            onDone={changePatterns}
            placeholder="Find a pattern"
            search={async query =>
              (await findPatterns(query)).map(option => ({
                id: option.id,
                title: option.title,
                meta: `${option.priority}, ${option.incidentCount} ${
                  option.incidentCount === 1 ? "incident" : "incidents"
                }`,
              }))
            }
            title="Add to pattern"
            triggerLabel="Add to pattern"
          />
        )}
      </section>
      {document && (
        <SourcePanel
          busy={isPending}
          document={document}
          error={panelError}
          evidenceUses={evidenceUses}
          incident={incident}
          isAdmin={isAdmin}
          nowIso={now}
          onClose={closePanel}
          onOpenDocument={id => (id ? openSource(id) : closePanel())}
          onRemoveSource={removeSource}
        />
      )}
      {edit.editing && (
        <SaveBar
          dirty={edit.dirty}
          error={edit.error}
          leaveMessage={edit.leaveMessage}
          leaving={edit.leaving}
          onCancel={edit.cancel}
          onLeave={edit.answerLeave}
          onSave={edit.leaving ? edit.saveAndLeave : edit.save}
          saving={edit.saving}
        />
      )}
      <Toast onHold={holdToast} toast={toast} variant="atlas" />
    </Page>
  );
}

const Subtitle = styled.p`
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13.5px;

  span {
    color: ${COLORS.rdTextFaint};
  }
`;

const Cards = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
`;

const cardBase = css`
  border-radius: 14px;
  font: inherit;
  text-align: left;
`;

const SourceCard = styled.button<{ $compact: boolean; $selected?: boolean }>`
  ${cardBase}
  display: flex;
  flex: ${({ $compact }) => ($compact ? "1 1 120px" : "1 1 200px")};
  flex-direction: column;
  max-width: ${({ $compact }) => ($compact ? "none" : "340px")};
  gap: 8px;
  min-width: 0;
  padding: 14px;
  border: 0;
  background: ${({ $selected }) =>
    $selected ? COLORS.rdActionTint : COLORS.atlasPanel};
  color: ${COLORS.rdTextInk};
  cursor: pointer;

  &:hover {
    background: ${({ $selected }) =>
      $selected ? COLORS.rdActionTint : COLORS.rdTintNeutral};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const Site = styled.span`
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  max-width: 100%;
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  white-space: nowrap;
`;

const Truncate = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
`;

const CardTitle = styled.span<{ $compact: boolean; $reading?: boolean }>`
  max-width: 100%;
  color: ${({ $reading }) =>
    $reading ? COLORS.rdActionText : COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  ${({ $compact }) =>
    $compact
      ? css`
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        `
      : css`
          overflow-wrap: anywhere;
        `}
`;

const CardMeta = styled.span`
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
`;

const MoreCard = styled.button`
  ${cardBase}
  display: flex;
  flex: 0 0 110px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 94px;
  border: 0;
  background: ${COLORS.atlasPanel};
  color: ${COLORS.rdTextBody};
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }
`;

const Stack = styled.span`
  display: flex;

  & > span + span {
    margin-left: -5px;
  }
`;

const AddCard = styled.button`
  ${cardBase}
  display: flex;
  flex: 0 0 120px;
  align-items: center;
  justify-content: center;
  min-height: 94px;
  border: 1px dashed ${COLORS.rdBorderStrong};
  background: none;
  color: ${COLORS.rdActionText};
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;

  &:hover,
  &[aria-expanded="true"] {
    background: ${COLORS.rdPanelRail};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const NoSources = styled.p`
  align-self: center;
  color: ${COLORS.rdTextSubtle};
  font-size: 13.5px;
`;

const AddForm = styled.form`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
`;

const LinkField = styled.input`
  ${atlasFieldBox}
  flex: 1;
  min-width: 200px;
  padding: 7px 12px;
  border-radius: 999px;
`;

const UploadButton = styled.button`
  padding: 4px 10px;
  border: 0;
  border-radius: 8px;
  background: ${COLORS.rdTintNeutral};
  color: ${COLORS.rdTextBody};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: default;
`;

const AddError = styled.p`
  flex-basis: 100%;
  color: ${COLORS.atlasDangerText};
  font-size: 13px;
`;

const Summary = styled.p`
  color: #27272a;
  font-size: 15px;
  line-height: 24px;
  white-space: pre-line;
`;

const Muted = styled.p`
  color: ${COLORS.rdTextSubtle};
  font-size: 14px;
`;

const Rows = styled.ul`
  list-style: none;
`;

const PatternLink = styled(Link)`
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 8px;
  border-bottom: 1px solid ${COLORS.rdRowDivider};
  color: ${COLORS.rdTextBody};
  font-size: 13.5px;
  text-decoration: none;

  &:hover strong {
    text-decoration: underline;
  }
`;

const PatternText = styled.span`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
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

const Column = styled.span<{
  $width: number;
  $align?: "right";
  $hideBelow?: number;
  $muted?: boolean;
}>`
  flex-shrink: 0;
  width: ${({ $width }) => $width}px;
  overflow: hidden;
  color: ${({ $muted }) => ($muted ? COLORS.rdTextSubtle : "inherit")};
  text-align: ${({ $align }) => $align ?? "left"};
  text-overflow: ellipsis;
  white-space: nowrap;

  @media (max-width: ${({ $hideBelow }) => $hideBelow ?? 0}px) {
    display: ${({ $hideBelow }) => ($hideBelow ? "none" : "inline")};
  }

  @media (max-width: 600px) {
    width: auto;
  }
`;

const Empty = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 16px 8px 4px;
  font-size: 13.5px;

  strong {
    color: ${COLORS.rdTextInk};
    font-weight: 500;
  }

  span {
    color: ${COLORS.rdTextSubtle};
    font-size: 12.5px;
  }
`;
