"use client";

import type { MoreMenuItem } from "@/components/research/MoreMenu";
import type {
  IncidentDetail,
  IncidentRef,
  SourceDocument,
} from "@/lib/library/incidents";
import type { FormEvent } from "react";
import { useEffect, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import styled, { css } from "styled-components";
import {
  findPatterns,
  recordAccidentVisit,
  removeIncidentSource,
  setIncidentArchived,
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
import {
  ArchivedTag,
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
import SourceIcon from "@/components/SourceIcon";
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
import { atlasFieldBox, AtlasQuietButton } from "@/styles/controls";

const ADD_FAILED = "Couldn’t add this source. Try again.";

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
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast, showToast, holdToast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [adding, setAdding] = useState(false);
  // The link or file being read, shown on a card until it is attached.
  const [reading, setReading] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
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

  useEffect(() => {
    void recordAccidentVisit(incident.id).catch(error =>
      console.error("Unable to record incident visit", error),
    );
  }, [incident.id]);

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

  // Both kinds go through the import routes, which attach to this incident
  // when they are given its id.
  const addSource = async (label: string, request: () => Promise<Response>) => {
    setReading(label);
    try {
      const response = await request();
      const result = response.redirected ? null : await response.json();
      if (response.ok && result?.status === "saved") {
        setAdding(false);
        showToast("Source added");
        router.refresh();
      } else {
        showToast(
          typeof result?.message === "string" ? result.message : ADD_FAILED,
        );
      }
    } catch {
      showToast(ADD_FAILED);
    } finally {
      setReading(null);
    }
  };

  const addLink = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const url = String(new FormData(form).get("url") ?? "").trim();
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
      showToast("Enter an HTTP or HTTPS link.");
      return;
    }
    form.reset();
    void addSource(sourceDomain(url, url), () =>
      fetch("/intelligence/import-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, itemId: incident.id }),
      }),
    );
  };

  const addFile = (file: File) => {
    const data = new FormData();
    data.set("file", file);
    data.set("itemId", incident.id);
    data.set("sourceUrl", "");
    data.set("publishedDate", "");
    void addSource(file.name, () =>
      fetch("/intelligence/upload", { method: "POST", body: data }),
    );
  };

  const removeSource = (id: string) =>
    startTransition(async () => {
      const result = await removeIncidentSource(incident.id, id);
      showToast(result.ok ? "Source removed" : result.message);
    });

  const changePatterns = (add: string[], remove: string[]) =>
    startTransition(async () => {
      const result = await setIncidentPatterns(incident.id, add, remove);
      if (!result.ok) {
        showToast(result.message);
        return;
      }
      const { added, removed } = result;
      const parts = [
        added && `added to ${added === 1 ? "1 pattern" : `${added} patterns`}`,
        removed &&
          `removed from ${removed === 1 ? "1 pattern" : `${removed} patterns`}`,
      ].filter(Boolean);
      const message = parts.join(", ");
      showToast(
        message
          ? message.charAt(0).toUpperCase() + message.slice(1)
          : "Nothing changed. A pattern may have been archived.",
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
  ];

  if (isAdmin) {
    menuItems.push({
      label: incident.archived ? "Restore incident" : "Archive incident",
      danger: !incident.archived,
      onSelect: () => {
        startTransition(async () => {
          const archived = !incident.archived;
          const result = await setIncidentArchived(incident.id, archived);
          showToast(
            result.ok
              ? archived
                ? "Incident archived"
                : "Incident restored"
              : result.message,
          );
        });
      },
    });
  }

  const sources = incident.sources;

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
            {incident.archived && <ArchivedTag>Archived</ArchivedTag>}
            {incident.updatedAt && (
              <UpdatedLabel>
                Updated {ago(incident.updatedAt, now)}
              </UpdatedLabel>
            )}
          </Subtitle>
        </TitleBlock>
        <HeaderActions>
          <HeaderButton
            aria-disabled="true"
            aria-label="Save to group"
            title="Saving to groups is coming later"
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
              onClick={edit.toggle}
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
          {sources.map(source => (
            <SourceCard
              key={source.id}
              $selected={source.id === documentId}
              aria-current={source.id === documentId || undefined}
              data-source-id={source.id}
              onClick={() => openSource(source.id)}
              type="button"
            >
              <Site>
                <SourceIcon
                  domain={sourceDomain(source.url, source.url)}
                  name={source.uploaded ? "PDF" : source.publisher}
                  size={16}
                />
                {source.format === "pdf"
                  ? "PDF"
                  : sourceDomain(source.url, source.url)}
              </Site>
              <CardTitle>
                {source.title?.trim() || sourceDomain(source.url, source.url)}
              </CardTitle>
              <CardMeta>{cardLine(source, now) || "Source"}</CardMeta>
            </SourceCard>
          ))}
          {reading !== null && (
            <ReadingCard role="status">
              <Site>{reading}</Site>
              <Reading>Reading…</Reading>
            </ReadingCard>
          )}
          {isAdmin && !adding && (
            <AddCard onClick={() => setAdding(true)} type="button">
              + Add source
            </AddCard>
          )}
        </Cards>
        {isAdmin && adding && (
          <AddRow onSubmit={addLink}>
            <LinkInput
              autoFocus
              aria-label="Source link"
              disabled={reading !== null}
              maxLength={2048}
              name="url"
              placeholder="Paste a link"
              type="url"
              onKeyDown={event => {
                if (event.key === "Escape") setAdding(false);
              }}
            />
            <AtlasQuietButton
              disabled={reading !== null}
              onClick={() => fileInput.current?.click()}
              type="button"
            >
              Upload PDF
            </AtlasQuietButton>
            <input
              ref={fileInput}
              accept="application/pdf,.pdf"
              hidden
              type="file"
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) addFile(file);
              }}
            />
          </AddRow>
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
        {incident.adminOnly ? (
          <Empty>
            <strong>ZAP only · Admins only</strong>
            <span>This incident can’t be added to shared patterns.</span>
          </Empty>
        ) : incident.patterns.length ? (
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
        {isAdmin && !incident.adminOnly && (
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
          evidenceUses={evidenceUses}
          incident={incident}
          nowIso={now}
          onClose={closePanel}
          onRemove={isAdmin ? () => removeSource(document.id) : undefined}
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
  align-items: center;
`;

const UpdatedLabel = styled.span`
  color: ${COLORS.rdTextFaint};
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

const SourceCard = styled.button<{ $selected?: boolean }>`
  ${cardBase}
  display: flex;
  flex: 1 1 200px;
  flex-direction: column;
  max-width: 340px;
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

const CardTitle = styled.span`
  max-width: 100%;
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  overflow-wrap: anywhere;
`;

const CardMeta = styled.span`
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
`;

const ReadingCard = styled.div`
  ${cardBase}
  display: flex;
  flex: 1 1 200px;
  flex-direction: column;
  max-width: 340px;
  gap: 8px;
  min-width: 0;
  padding: 14px;
  background: ${COLORS.atlasPanel};
`;

const Reading = styled.span`
  color: ${COLORS.rdActionText};
  font-size: 14px;
  font-weight: 500;
`;

const AddRow = styled.form`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
`;

const LinkInput = styled.input`
  ${atlasFieldBox}
  flex: 1;
  min-width: 0;
  height: 34px;
  border-radius: 999px;
  padding: 0 14px;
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

  &:hover {
    background: ${COLORS.rdPanelRail};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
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
