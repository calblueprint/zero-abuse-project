"use client";

import type { LibraryFilters } from "@/lib/research-library/filters";
import type { LibraryRow, LibraryView } from "@/lib/research-library/rows";
import type { SavedGroup } from "@/lib/research-library/saved";
import { useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import PlusIcon from "@/assets/icons/research-library/plus.svg";
import { newIncidentRow, newPatternRow } from "@/lib/research-library/create";
import {
  emptyFilters,
  writeFilterParams,
} from "@/lib/research-library/filters";
import COLORS from "@/styles/colors";
import { onest } from "@/styles/fonts";
import AddIncidentDialog from "./AddIncidentDialog";
import CreatePatternDialog from "./CreatePatternDialog";
import LibraryPanel from "./LibraryPanel";
import UndoToast from "./UndoToast";
import { useLibraryState } from "./useLibraryState";

type ResearchLibraryViewProps = {
  patterns: LibraryRow[];
  incidents: LibraryRow[];
  initialView?: LibraryView;
  /** The signed-in user's saved groups. */
  initialGroups: SavedGroup[];
  /** Filters from the URL, for the initial view. */
  initialFilters?: LibraryFilters;
  now: string;
};

const VIEWS: { value: LibraryView; label: string; newLabel: string }[] = [
  { value: "patterns", label: "Patterns", newLabel: "New pattern" },
  { value: "incidents", label: "Incidents", newLabel: "New incident" },
];

/**
 * The research library's content column (Figma "3.1 library").
 *
 * Deliberately knows nothing about the app shell (sidebar, top bar): the
 * route's page.tsx decides what wraps it, so this can drop into the new
 * shell unchanged.
 */
export default function ResearchLibraryView({
  patterns,
  incidents,
  initialView = "patterns",
  initialGroups,
  initialFilters,
  now,
}: ResearchLibraryViewProps) {
  const [view, setView] = useState<LibraryView>(initialView);
  // A search carried over by "Search incidents for …" / "Search everywhere".
  const [carriedSearch, setCarriedSearch] = useState("");
  const [creating, setCreating] = useState<LibraryView | null>(null);
  // Both views share one store, so saving, grouping and archiving stay in
  // sync and the Archived tab can list patterns and incidents together.
  const { rowsByView, groups, toast, dismissToast, actions } = useLibraryState(
    { patterns, incidents },
    initialGroups,
  );
  const archivedRows = [...rowsByView.patterns, ...rowsByView.incidents].filter(
    row => row.archived,
  );
  const current = VIEWS.find(option => option.value === view) ?? VIEWS[0];

  const selectView = (next: LibraryView, search = "") => {
    if (next === view) return;
    setCarriedSearch(search);
    const url = new URL(window.location.href);
    if (next === "incidents") url.searchParams.set("view", "incidents");
    else url.searchParams.delete("view");
    // Filters belong to one view; switching starts the other view unfiltered.
    writeFilterParams(url.searchParams, emptyFilters());
    window.history.replaceState(null, "", url);
    setView(next);
  };

  return (
    <Root className={onest.className}>
      <Header>
        <Eyebrow>Research library</Eyebrow>
        <HeadingRow>
          <ViewSwitch role="group" aria-label="Library view">
            {VIEWS.map(option => (
              <ViewButton
                key={option.value}
                type="button"
                aria-pressed={option.value === view}
                $active={option.value === view}
                onClick={() => selectView(option.value)}
              >
                <ViewLabel>{option.label}</ViewLabel>
                <ViewCount>
                  {rowsByView[option.value].filter(row => !row.archived).length}
                </ViewCount>
              </ViewButton>
            ))}
          </ViewSwitch>
          <PrimaryAction type="button" onClick={() => setCreating(view)}>
            <Image src={PlusIcon} alt="" width={14} height={14} />
            {current.newLabel}
          </PrimaryAction>
        </HeadingRow>
      </Header>
      {/* key resets search, tab, selection and paging when the view changes. */}
      <LibraryPanel
        key={view}
        view={view}
        rows={rowsByView[view]}
        archivedRows={archivedRows}
        groups={groups}
        actions={actions}
        initialFilters={
          view === initialView && initialFilters
            ? initialFilters
            : emptyFilters()
        }
        initialSearch={carriedSearch}
        onSearchOtherView={query =>
          selectView(view === "patterns" ? "incidents" : "patterns", query)
        }
        now={now}
      />
      {/* TODO(backend): Save created patterns and incidents. */}
      <CreatePatternDialog
        open={creating === "patterns"}
        incidents={rowsByView.incidents.filter(row => !row.archived)}
        onClose={() => setCreating(null)}
        onCreate={input =>
          actions.addRow(
            newPatternRow({ id: crypto.randomUUID(), ...input }, new Date()),
          )
        }
      />
      <AddIncidentDialog
        open={creating === "incidents"}
        onClose={() => setCreating(null)}
        onCreate={input =>
          actions.addRow(
            newIncidentRow({ id: crypto.randomUUID(), ...input }, new Date()),
          )
        }
      />
      <UndoToast toast={toast} onDismiss={dismissToast} />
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
  gap: 12px 28px;
`;

const ViewSwitch = styled.div`
  display: flex;
  align-items: baseline;
  gap: 28px;
`;

const ViewButton = styled.button<{ $active: boolean }>`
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
  cursor: pointer;

  > span:last-child {
    color: ${({ $active }) =>
      $active ? COLORS.rdTextSubtle : COLORS.rdTextDisabled};
  }

  &:hover:not([aria-pressed="true"]) {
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

const PrimaryAction = styled.button`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: none;
  border-radius: 8px;
  background: ${COLORS.rdActionTint};
  color: ${COLORS.rdActionText};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
`;
