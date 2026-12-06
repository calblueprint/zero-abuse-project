"use client";

import type { PatternDetail } from "@/db/queries/patterns";
import type {
  IncidentDetail,
  IncidentRef,
  SourceDocument,
} from "@/lib/library/incidents";
import type { PatternPriority } from "@/lib/library/pattern-filters";
import type { IncidentTab } from "./IncidentPanel";
import type { MoreMenuItem } from "./MoreMenu";
import { useEffect, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import styled from "styled-components";
import {
  recordAccidentVisit,
  removeIncidentSource,
} from "@/app/(authenticated)/(approved)/accidents/[itemId]/actions";
import { formatTimeAgo } from "@/app/(authenticated)/(approved)/admin/sources/view";
import { formatShortDate } from "@/app/(authenticated)/(approved)/admin/users/view";
import {
  archivePattern,
  findIncidents,
  recordPatternVisit,
  restorePattern,
  setPatternPriority,
  updatePattern,
  updatePatternIncidents,
} from "@/app/(authenticated)/(approved)/patterns/[patternId]/actions";
import EditIcon from "@/assets/icons/edit.svg";
import { InlineField, TextArea, TitleInput } from "@/components/edit/fields";
import SaveBar from "@/components/edit/SaveBar";
import { BookmarkIcon } from "@/components/library/styles";
import Toast, { useToast } from "@/components/Toast";
import useEditMode from "@/lib/hooks/useEditMode";
import {
  countPlatforms,
  evidenceLabel,
  formatReportingPeriod,
  summarizeLocations,
} from "@/lib/library/incidents";
import { sourceDomain } from "@/lib/library/rows";
import COLORS from "@/styles/colors";
import ChecklistPopover from "./ChecklistPopover";
import IncidentPanel from "./IncidentPanel";
import MoreMenu from "./MoreMenu";
import PriorityTag, { PriorityMenu } from "./PriorityTag";
import SourceIcon from "./SourceIcon";
import {
  Breadcrumb,
  ColumnLabels,
  EditButton,
  Facts,
  HeaderActions,
  HeaderButton,
  Meta,
  Page,
  SectionHeading,
  SourcePill,
  Space,
  Title,
  TitleBlock,
  TitleRow,
} from "./styles";

const COMING_SOON = "Coming soon";

function updatedLabel(iso: string | null, nowIso: string) {
  if (!iso) return null;
  const ago = formatTimeAgo(iso, Date.parse(nowIso));
  return `Updated ${ago ? ago.replace(/^Just/, "just") : formatShortDate(iso, nowIso)}`;
}

// The three sites behind the most documents, plus how many others.
function topDomains(incidents: IncidentDetail[]) {
  const counts = new Map<string, { count: number; publisher: string | null }>();
  for (const source of incidents.flatMap(incident => incident.sources)) {
    const domain = sourceDomain(source.url, source.url);
    const entry = counts.get(domain) ?? { count: 0, publisher: null };
    counts.set(domain, {
      count: entry.count + 1,
      publisher: entry.publisher ?? source.publisher,
    });
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1].count - a[1].count);
  return { top: ranked.slice(0, 3), others: Math.max(ranked.length - 3, 0) };
}

export default function PatternView({
  pattern,
  incidents,
  evidenceUses,
  openedIds,
  isAdmin,
  now,
}: {
  pattern: PatternDetail;
  incidents: IncidentDetail[];
  evidenceUses: Record<string, IncidentRef[]>;
  // Incidents this person has opened before, for the quieter row style.
  openedIds: string[];
  isAdmin: boolean;
  now: string;
}) {
  const searchParams = useSearchParams();
  const { toast, showToast, holdToast } = useToast();
  const [isPending, startTransition] = useTransition();
  const edit = useEditMode({
    initial: {
      title: pattern.title,
      summary: pattern.summary,
      whatChanged: pattern.whatChanged,
    },
    labels: {
      title: "title",
      summary: "summary",
      whatChanged: "What changed line",
    },
    fallbackHref: `/patterns/${pattern.id}`,
    onSave: async changes => {
      const result = await updatePattern(pattern.id, changes);
      if (result.ok) showToast("Changes saved");
      return result;
    },
  });
  const [pendingPriority, setPendingPriority] =
    useState<PatternPriority | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [tab, setTab] = useState<IncidentTab>("overview");
  const [opened, setOpened] = useState(() => new Set(openedIds));
  // Selection does nothing yet; the selection bar comes with saved groups.
  const [checked, setChecked] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    void recordPatternVisit(pattern.id).catch(error =>
      console.error("Unable to record pattern visit", error),
    );
  }, [pattern.id]);

  // ?incident= and ?source= are set with the history API, so opening the
  // panel doesn't refetch the page.
  const incidentId = searchParams.get("incident");
  const documentId = searchParams.get("source");
  const index = incidents.findIndex(incident => incident.id === incidentId);
  const selected = index >= 0 ? incidents[index] : null;

  const setPanelParams = (next: {
    incident: string | null;
    source?: string;
  }) => {
    const params = new URLSearchParams(window.location.search);
    if (next.incident) params.set("incident", next.incident);
    else params.delete("incident");
    if (next.source) params.set("source", next.source);
    else params.delete("source");

    const query = params.toString();
    const url = `${window.location.pathname}${query ? `?${query}` : ""}`;
    // A new history entry when opening, so Back closes the panel.
    if (next.incident && !incidentId) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  };

  const openIncident = (id: string, nextTab: IncidentTab = "overview") => {
    setTab(nextTab);
    setPanelError(null);
    setPanelParams({ incident: id });
    if (!opened.has(id)) {
      setOpened(current => new Set(current).add(id));
      void recordAccidentVisit(id).catch(error =>
        console.error("Unable to record incident visit", error),
      );
    }
  };

  const closePanel = () => {
    const id = incidentId;
    setPanelParams({ incident: null });
    setTimeout(() =>
      document
        .querySelector<HTMLElement>(`[data-incident-id="${id}"] button`)
        ?.focus(),
    );
  };

  const step = (delta: -1 | 1) => {
    const next = incidents[index + delta];
    if (next) openIncident(next.id, tab);
  };

  // The open incident left this pattern (removed here or elsewhere).
  useEffect(() => {
    if (!incidentId || selected || isPending) return;
    const params = new URLSearchParams(window.location.search);
    params.delete("incident");
    params.delete("source");
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`,
    );
  }, [incidentId, selected, isPending]);

  // J and K move through incidents while the panel is open.
  useEffect(() => {
    if (!selected) return;
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target.closest(
          "input, textarea, select, [contenteditable], :popover-open",
        )
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key !== "j" && key !== "k") return;
      const next = incidents[index + (key === "j" ? 1 : -1)];
      if (!next) return;
      event.preventDefault();
      openIncident(next.id, tab);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  });

  const changePriority = (priority: PatternPriority) =>
    startTransition(async () => {
      setPendingPriority(priority);
      const result = await setPatternPriority(pattern.id, priority);
      setPendingPriority(null);
      if (!result.ok) showToast(result.message);
    });

  const changeIncidents = (add: string[], remove: string[]) =>
    startTransition(async () => {
      const result = await updatePatternIncidents(pattern.id, add, remove);
      if (!result.ok) {
        showToast(result.message);
        return;
      }
      const parts = [
        add.length && `Added ${add.length}`,
        remove.length && `removed ${remove.length}`,
      ].filter(Boolean);
      const sentence = parts.join(", ");
      showToast(
        `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)} ${
          add.length + remove.length === 1 ? "incident" : "incidents"
        }`,
      );
    });

  const removeFromPattern = () => {
    if (!selected) return;
    const next = incidents[index + 1] ?? incidents[index - 1];
    startTransition(async () => {
      const result = await updatePatternIncidents(
        pattern.id,
        [],
        [selected.id],
      );
      if (!result.ok) {
        setPanelError(result.message);
        return;
      }
      if (next) openIncident(next.id, tab);
      else closePanel();
    });
  };

  const removeSource = (document: SourceDocument) =>
    startTransition(async () => {
      setPanelError(null);
      const result = await removeIncidentSource(document.id);
      if (!result.ok) {
        setPanelError(result.message);
        return;
      }
      setTab("sources");
      setPanelParams({ incident: document.itemId });
    });

  const restore = (previousStatus: string | null) =>
    startTransition(async () => {
      const result = await restorePattern(pattern.id, previousStatus);
      showToast(result.ok ? "Pattern restored" : result.message);
    });

  const archive = () =>
    startTransition(async () => {
      const result = await archivePattern(pattern.id);
      if (!result.ok) {
        showToast(result.message);
        return;
      }
      showToast("Pattern archived", {
        label: "Undo",
        onClick: () => restore(result.previousStatus),
      });
    });

  const copyLink = () => {
    const url = `${window.location.origin}/patterns/${pattern.id}`;
    navigator.clipboard.writeText(url).then(
      () => showToast("Link copied"),
      () => showToast("Couldn't copy the link"),
    );
  };

  // Add to brief and change history are placeholders for now.
  const menuItems: MoreMenuItem[] = [
    { label: "Copy link", shortcut: "L", onSelect: copyLink },
    {
      label: "Add to brief",

      shortcut: "B",
      hint: COMING_SOON,
      onSelect: () => {},
    },
    {
      label: "View change history",

      dividerBefore: true,
      hint: COMING_SOON,
      onSelect: () => {},
    },
  ];
  // Restoring belongs in the library's Archived view; here only Undo.
  if (isAdmin && !pattern.archived) {
    menuItems.push({
      label: "Archive pattern",
      danger: true,
      onSelect: archive,
    });
  }

  const priority = pendingPriority ?? pattern.priority;
  const sourceUrls = new Set(
    incidents.flatMap(incident => incident.sources.map(source => source.url)),
  );
  const domains = topDomains(incidents);
  const facts: [string, string][] = [
    ["Incidents", String(incidents.length)],
    ["Sources", String(sourceUrls.size)],
    [
      "Reporting period",
      formatReportingPeriod(
        incidents.map(incident => incident.publishedAt),
        now,
      ) ?? "—",
    ],
    [
      "Locations",
      summarizeLocations(incidents.flatMap(incident => incident.locations)) ??
        "—",
    ],
    [
      "Platforms",
      countPlatforms(incidents)
        ? `${countPlatforms(incidents)} ${countPlatforms(incidents) === 1 ? "platform" : "platforms"}`
        : "—",
    ],
  ];

  return (
    <Page aria-labelledby="pattern-title">
      <Breadcrumb aria-label="Breadcrumb">
        <Link href="/library">Research library</Link>
        <span aria-hidden="true">/</span>
        <Link href="/library">Patterns</Link>
      </Breadcrumb>
      <TitleRow>
        <TitleBlock>
          {edit.editing ? (
            <TitleInput
              autoFocus
              aria-label="Title"
              id="pattern-title"
              maxLength={300}
              {...edit.field("title")}
            />
          ) : (
            <Title id="pattern-title">{pattern.title}</Title>
          )}
          <Meta>
            {isAdmin && !pattern.archived ? (
              <PriorityMenu
                busy={isPending}
                onChange={changePriority}
                priority={priority}
              />
            ) : (
              <PriorityTag priority={priority} suffix=" priority" />
            )}
            {pattern.archived && <ArchivedTag>Archived</ArchivedTag>}
            <span>{updatedLabel(pattern.updatedAt, now)}</span>
          </Meta>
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
            label="More pattern actions"
          />
        </HeaderActions>
      </TitleRow>
      <Space $height={28} />
      {edit.editing ? (
        <>
          <TextArea
            aria-label="Summary"
            maxLength={10000}
            placeholder="What keeps showing up across these incidents?"
            {...edit.field("summary")}
          />
          <InlineField>
            <strong>What changed</strong>
            <input
              maxLength={1000}
              placeholder="What's new since the last update"
              {...edit.field("whatChanged")}
            />
          </InlineField>
        </>
      ) : (
        <>
          {pattern.summary ? (
            <Summary>{pattern.summary}</Summary>
          ) : (
            <Muted>No summary yet.</Muted>
          )}
          {pattern.whatChanged && (
            <WhatChanged>
              <strong>What changed</strong>
              <span>{pattern.whatChanged}</span>
            </WhatChanged>
          )}
        </>
      )}
      {domains.top.length > 0 && (
        <Pills aria-label="Pattern sources">
          {domains.top.map(([domain, { publisher }]) => (
            <SourcePill key={domain}>
              <SourceIcon domain={domain} name={publisher} />
              {domain}
            </SourcePill>
          ))}
          {domains.others > 0 && (
            <SourcePill
              aria-label={`${domains.others} more sources`}
              style={{ paddingLeft: 10 }}
            >
              +{domains.others}
            </SourcePill>
          )}
        </Pills>
      )}
      <Space $height={28} />
      <Facts>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </Facts>
      <Space $height={44} />
      <section aria-labelledby="incidents-heading">
        <ColumnLabels>
          <SectionHeading id="incidents-heading">
            Incidents <span>{incidents.length}</span>
          </SectionHeading>
          <Column $width={150} $hideBelow={900} aria-hidden="true">
            Location
          </Column>
          <Column $width={170} $hideBelow={1100} aria-hidden="true">
            Evidence
          </Column>
          <Column $width={100} $hideBelow={1100} aria-hidden="true">
            Also in
          </Column>
          <Column $width={104} $align="right" aria-hidden="true">
            Date of incident
          </Column>
        </ColumnLabels>
        <Rows>
          {incidents.map(incident => {
            const unopened = !opened.has(incident.id);
            const others = incident.patterns.filter(
              item => item.id !== pattern.id,
            ).length;
            return (
              <Row
                key={incident.id}
                $selected={incident.id === incidentId}
                $unopened={unopened}
                data-incident-id={incident.id}
              >
                <Select>
                  <Checkbox
                    aria-label={`Select ${incident.title}`}
                    checked={checked.has(incident.id)}
                    onChange={() =>
                      setChecked(current => {
                        const next = new Set(current);
                        if (next.has(incident.id)) next.delete(incident.id);
                        else next.add(incident.id);
                        return next;
                      })
                    }
                    type="checkbox"
                  />
                  <BookmarkButton
                    aria-label={`Save ${incident.title} to a group`}
                    title={COMING_SOON}
                    type="button"
                  >
                    <BookmarkIcon filled={false} />
                  </BookmarkButton>
                </Select>
                <OpenButton
                  aria-current={incident.id === incidentId || undefined}
                  onClick={() => openIncident(incident.id)}
                  type="button"
                >
                  <strong>{incident.title}</strong>
                  <small>{incident.type ?? "Incident"}</small>
                </OpenButton>
                <Column $width={150} $hideBelow={900}>
                  {incident.location ?? "—"}
                </Column>
                <Column $width={170} $hideBelow={1100}>
                  {evidenceLabel(incident.sources.length)}
                </Column>
                <Column $width={100} $hideBelow={1100}>
                  {others > 0 && (
                    <AlsoIn
                      onClick={() => openIncident(incident.id, "patterns")}
                      type="button"
                    >
                      {others} {others === 1 ? "other" : "others"}
                    </AlsoIn>
                  )}
                </Column>
                <Column $width={104} $align="right" data-date="">
                  {incident.publishedAt
                    ? formatShortDate(incident.publishedAt, now)
                    : "—"}
                </Column>
              </Row>
            );
          })}
        </Rows>
        {!incidents.length && (
          <Muted as="p" style={{ padding: "16px 8px" }}>
            No incidents in this pattern yet.
          </Muted>
        )}
        {isAdmin && (
          <ChecklistPopover
            busy={isPending}
            checkedIds={incidents.map(incident => incident.id)}
            onDone={changeIncidents}
            placeholder="Find an incident"
            search={async query =>
              (await findIncidents(query)).map(option => ({
                id: option.id,
                title: option.title,
                meta: [
                  option.type,
                  option.publishedAt &&
                    formatShortDate(option.publishedAt, now),
                ]
                  .filter(Boolean)
                  .join(", "),
              }))
            }
            title="Add incident"
            triggerLabel="Add incident"
          />
        )}
      </section>
      {selected && (
        <IncidentPanel
          documentId={documentId}
          error={panelError}
          evidenceUses={evidenceUses}
          incident={selected}
          isAdmin={isAdmin}
          busy={isPending}
          nowIso={now}
          onClose={closePanel}
          onOpenDocument={id => {
            setPanelError(null);
            if (!id) setTab("sources");
            setPanelParams({ incident: selected.id, source: id ?? undefined });
          }}
          onRemoveFromPattern={removeFromPattern}
          onRemoveSource={removeSource}
          onStep={step}
          onTabChange={setTab}
          patternId={pattern.id}
          position={{ index, total: incidents.length }}
          tab={tab}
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

const Select = styled.span`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 12px;

  @media (max-width: 600px) {
    display: none;
  }
`;

const Checkbox = styled.input`
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: ${COLORS.rdAccent};
  cursor: pointer;
`;

const BookmarkButton = styled.button`
  display: inline-flex;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const ArchivedTag = styled.span`
  padding: 2px 7px;
  border-radius: 4px;
  background: ${COLORS.rdTagNeutralTint};
  color: ${COLORS.rdTagNeutralText};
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

const WhatChanged = styled.p`
  display: flex;
  gap: 8px;
  margin-top: 10px;
  font-size: 13.5px;

  strong {
    flex-shrink: 0;
    color: ${COLORS.rdTextInk};
    font-weight: 500;
  }

  span {
    color: ${COLORS.rdTextSubtle};
  }
`;

const Pills = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 22px;
`;

const Rows = styled.ul`
  list-style: none;
`;

const Row = styled.li<{ $selected: boolean; $unopened: boolean }>`
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 8px;
  border-bottom: 1px solid ${COLORS.rdRowDivider};
  background: ${({ $selected }) => ($selected ? COLORS.atlasSelected : "none")};
  color: ${COLORS.rdTextBody};
  font-size: 13.5px;

  strong {
    color: ${({ $unopened }) =>
      $unopened ? COLORS.rdTextInk : COLORS.rdTextBody};
    font-weight: ${({ $unopened }) => ($unopened ? 500 : 400)};
  }

  time,
  [data-date] {
    color: ${({ $unopened }) =>
      $unopened ? COLORS.rdTextInk : COLORS.rdTextSubtle};
    font-weight: ${({ $unopened }) => ($unopened ? 500 : 400)};
  }
`;

const OpenButton = styled.button`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  padding: 12px 0;
  border: 0;
  background: none;
  font: inherit;
  text-align: left;
  cursor: pointer;

  strong {
    overflow: hidden;
    font-size: 14px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  small {
    color: ${COLORS.rdTextSubtle};
    font-size: 12.5px;
  }

  &:hover strong {
    text-decoration: underline;
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const Column = styled.span<{
  $width: number;
  $align?: "right";
  $hideBelow?: number;
}>`
  flex-shrink: 0;
  width: ${({ $width }) => $width}px;
  overflow: hidden;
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

const AlsoIn = styled.button`
  padding: 0;
  border: 0;
  background: none;
  color: ${COLORS.rdActionText};
  font: inherit;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;
