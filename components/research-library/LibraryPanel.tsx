"use client";

import type {
  FilterCategory,
  LibraryFilters,
} from "@/lib/research-library/filters";
import type { LibraryRow, LibraryView } from "@/lib/research-library/rows";
import type { ItemRef, SavedGroup } from "@/lib/research-library/saved";
import type { SaveTarget } from "./SaveToGroupPopover";
import type { LibraryActions } from "./useLibraryState";
import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import SearchIcon from "@/assets/icons/research-library/search.svg";
import SelectMenu from "@/components/SelectMenu";
import {
  activeCategories,
  CATEGORY_LABELS,
  clearCategory,
  describeNoResults,
  emptyFilters,
  filterChips,
  matchesFilters,
  mostLimitingCategory,
  writeFilterParams,
} from "@/lib/research-library/filters";
import { buildLocationTree } from "@/lib/research-library/locations";
import COLORS from "@/styles/colors";
import ArchivedList from "./ArchivedList";
import { FilterChips, NoResults } from "./FilterChips";
import FilterPanel from "./FilterPanel";
import LibraryTable from "./LibraryTable";
import SavedGroups from "./SavedGroups";
import SaveToGroupPopover from "./SaveToGroupPopover";

type Tab = "all" | "new" | "saved" | "archived";
type Sort = "Most recent" | "Oldest";

const PAGE_SIZE = 10;
const SORT_OPTIONS = [
  { value: "Most recent", label: "Most recent" },
  { value: "Oldest", label: "Oldest" },
] as const;

const NOUNS: Record<LibraryView, { one: string; many: string }> = {
  patterns: { one: "pattern", many: "patterns" },
  incidents: { one: "incident", many: "incidents" },
};

const inTab = (row: LibraryRow, tab: Tab) =>
  tab === "archived"
    ? row.archived
    : !row.archived &&
      (tab === "all" || (tab === "new" ? row.isNew : row.saved));

const KIND = { patterns: "pattern", incidents: "incident" } as const;

export default function LibraryPanel({
  view,
  rows,
  archivedRows,
  groups,
  actions,
  initialFilters,
  now,
}: {
  view: LibraryView;
  rows: LibraryRow[];
  /** Archived patterns and incidents together, for the Archived tab. */
  archivedRows: LibraryRow[];
  groups: SavedGroup[];
  actions: LibraryActions;
  initialFilters: LibraryFilters;
  /** ISO time the server rendered at, so date filters agree on both sides. */
  now: string;
}) {
  const [saveTarget, setSaveTarget] = useState<SaveTarget | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("Most recent");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [filters, setFiltersState] = useState(initialFilters);
  const noun = NOUNS[view];
  const referenceDate = useMemo(() => new Date(now), [now]);

  // Keep the filters in the URL so a filtered view can be shared or reloaded.
  useEffect(() => {
    const url = new URL(window.location.href);
    writeFilterParams(url.searchParams, filters);
    if (url.href !== window.location.href) {
      window.history.replaceState(null, "", url);
    }
  }, [filters]);

  const filteredRows = useMemo(
    () => rows.filter(row => matchesFilters(row, filters, view, referenceDate)),
    [rows, filters, view, referenceDate],
  );
  const locationTree = useMemo(
    () => buildLocationTree(rows.flatMap(row => row.facets.locations)),
    [rows],
  );
  const labels = useMemo(
    () => ({
      locations: new Map(
        [...locationTree.values()].map(node => [node.key, node.label]),
      ),
      sources: new Map(
        rows.flatMap(row =>
          row.facets.source
            ? [[row.facets.source.id, row.facets.source.name] as const]
            : [],
        ),
      ),
    }),
    [locationTree, rows],
  );
  const countFor = (
    category: FilterCategory,
    predicate: (row: LibraryRow) => boolean,
  ) =>
    rows.filter(
      row =>
        !row.archived &&
        matchesFilters(row, filters, view, referenceDate, category) &&
        predicate(row),
    ).length;

  const counts = useMemo(
    () => ({
      all: filteredRows.filter(row => inTab(row, "all")).length,
      new: filteredRows.filter(row => inTab(row, "new")).length,
      saved: filteredRows.filter(row => inTab(row, "saved")).length,
    }),
    [filteredRows],
  );

  const visibleRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    // The Archived tab lists both kinds and ignores this view's filters.
    const source = tab === "archived" ? archivedRows : filteredRows;
    const matches = source.filter(
      row =>
        inTab(row, tab) &&
        (!query ||
          [row.title, row.meta, row.detail.primary].some(text =>
            text.toLowerCase().includes(query),
          )),
    );
    const direction = sort === "Oldest" ? 1 : -1;
    return matches.sort((a, b) => {
      if (!a.sortDate || !b.sortDate) {
        return a.sortDate ? -1 : b.sortDate ? 1 : 0;
      }
      return a.sortDate.localeCompare(b.sortDate) * direction;
    });
  }, [filteredRows, archivedRows, tab, search, sort]);

  const pageCount = Math.max(1, Math.ceil(visibleRows.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount - 1);
  const pageRows = visibleRows.slice(
    activePage * PAGE_SIZE,
    (activePage + 1) * PAGE_SIZE,
  );
  const first = activePage * PAGE_SIZE + 1;
  const last = activePage * PAGE_SIZE + pageRows.length;

  const resetView = () => {
    setPage(0);
    setSelected(new Set());
  };
  const setFilters = (next: LibraryFilters) => {
    setFiltersState(next);
    resetView();
  };
  const hasFilters = activeCategories(filters, view).length > 0;
  const showNoResults =
    hasFilters &&
    tab !== "archived" &&
    !search.trim() &&
    visibleRows.length === 0;
  const blamed = showNoResults
    ? mostLimitingCategory(
        rows.filter(row => inTab(row, tab)),
        filters,
        view,
        referenceDate,
      )
    : null;
  const refs = (ids: string[]): ItemRef[] =>
    ids.map(id => ({ type: KIND[view], id }));

  const tabs: {
    value: Tab;
    label: string;
    count?: number;
    accent?: boolean;
  }[] = [
    { value: "all", label: `All ${noun.many}`, count: counts.all },
    { value: "new", label: "New", count: counts.new, accent: true },
    { value: "saved", label: "Saved", count: counts.saved },
    { value: "archived", label: "Archived" },
  ];

  return (
    <>
      <Controls>
        <Toolbar>
          <SearchField>
            <SearchIconBox>
              <Image src={SearchIcon} alt="" width={20} height={20} />
            </SearchIconBox>
            <SearchInput
              type="search"
              placeholder={`Search ${noun.many}`}
              aria-label={`Search ${noun.many}`}
              value={search}
              onChange={event => {
                setSearch(event.target.value);
                resetView();
              }}
            />
          </SearchField>
          <FilterPanel
            view={view}
            rows={rows}
            filters={filters}
            onChange={setFilters}
            countFor={countFor}
            locationTree={locationTree}
          />
          <SortSlot>
            <SelectMenu
              variant="pill"
              pillLabel="Sort"
              options={SORT_OPTIONS}
              value={sort}
              onChange={value => {
                setSort(value as Sort);
                resetView();
              }}
            />
          </SortSlot>
        </Toolbar>
        <FilterChips
          chips={filterChips(filters, view, labels)}
          onRemove={category => setFilters(clearCategory(filters, category))}
          onClearAll={() => setFilters(emptyFilters())}
        />
      </Controls>

      <TabList role="tablist" aria-label={`Filter ${noun.many}`}>
        {tabs.map(option => (
          <TabButton
            key={option.value}
            type="button"
            role="tab"
            aria-selected={tab === option.value}
            $active={tab === option.value}
            onClick={() => {
              setTab(option.value);
              resetView();
            }}
          >
            {option.label}
            {option.count !== undefined && (
              <Count
                $tone={
                  tab === option.value
                    ? "active"
                    : option.accent && option.count > 0
                      ? "accent"
                      : "neutral"
                }
              >
                {option.count}
              </Count>
            )}
          </TabButton>
        ))}
      </TabList>

      <Results>
        {counts.new > 0 &&
          tab !== "new" &&
          tab !== "archived" &&
          selected.size === 0 && (
            <Callout>
              <span>
                {counts.new} new {counts.new === 1 ? noun.one : noun.many} since
                your last visit
              </span>
              <CalloutAction
                type="button"
                onClick={() => {
                  setTab("new");
                  resetView();
                }}
              >
                Show new →
              </CalloutAction>
            </Callout>
          )}
        {showNoResults ? (
          <NoResults
            title={`No ${noun.many} match these filters`}
            description={describeNoResults(filters, view, labels)}
            removeLabel={blamed ? CATEGORY_LABELS[blamed] : undefined}
            onRemove={() =>
              blamed && setFilters(clearCategory(filters, blamed))
            }
            onClearAll={() => setFilters(emptyFilters())}
          />
        ) : tab === "saved" ? (
          <SavedGroups
            view={view}
            rows={visibleRows}
            groups={groups}
            actions={actions}
            emptyMessage={
              search.trim()
                ? `No saved ${noun.many} match “${search.trim()}”.`
                : `Nothing saved yet. Use the bookmark on any ${noun.one} to save it.`
            }
          />
        ) : tab === "archived" ? (
          <ArchivedList
            rows={pageRows}
            actions={actions}
            emptyMessage={
              search.trim()
                ? `Nothing archived matches “${search.trim()}”.`
                : "Nothing is archived."
            }
          />
        ) : (
          <LibraryTable
            view={view}
            rows={pageRows}
            selected={selected}
            onSelectedChange={setSelected}
            onBookmark={(row, anchor) => {
              const ref = { type: row.kind, id: row.id };
              // Bookmarking saves right away; picking groups is optional.
              if (!row.saved) actions.setSaved([ref], true);
              setSaveTarget({ anchor, items: [ref], canUnsave: row.saved });
            }}
            onSaveToGroup={(ids, anchor) =>
              setSaveTarget({ anchor, items: refs(ids), canUnsave: false })
            }
            onMarkRead={ids => actions.markRead(refs(ids))}
            onArchive={ids => actions.archive(refs(ids))}
            emptyMessage={
              search.trim()
                ? `No ${noun.many} match “${search.trim()}”.`
                : `No ${noun.many} here yet.`
            }
          />
        )}
      </Results>
      {saveTarget && (
        <SaveToGroupPopover
          target={saveTarget}
          groups={groups}
          actions={actions}
          onClose={() => setSaveTarget(null)}
        />
      )}

      {visibleRows.length > 0 && tab !== "saved" && (
        <Pagination aria-label="Pagination">
          <PageStatus>
            {first === 1 ? last : `${first}–${last}`} of {visibleRows.length}
          </PageStatus>
          <PageButton
            type="button"
            disabled={activePage === 0}
            onClick={() => {
              setPage(activePage - 1);
              setSelected(new Set());
            }}
          >
            Previous
          </PageButton>
          <PageButton
            type="button"
            disabled={activePage >= pageCount - 1}
            onClick={() => {
              setPage(activePage + 1);
              setSelected(new Set());
            }}
          >
            Next
          </PageButton>
        </Pagination>
      )}
    </>
  );
}

const Controls = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const Toolbar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const SearchField = styled.label`
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
  height: 40px;
  padding: 0 14px;
  border: 1px solid ${COLORS.rdBorderStrong};
  border-radius: 999px;
  background: ${COLORS.surface};
  filter: drop-shadow(0 1px 1px rgba(23, 23, 28, 0.05));

  &:focus-within {
    border-color: ${COLORS.rdAccent};
  }
`;

const SearchIconBox = styled.span`
  position: relative;
  flex: none;
  width: 18px;
  height: 18px;

  > img {
    position: absolute;
    top: 0;
    left: 0;
  }
`;

const SearchInput = styled.input`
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

  &::-webkit-search-cancel-button {
    cursor: pointer;
  }
`;

// Restyles the shared SelectMenu pill to the redesign's 40px toolbar control.
const SortSlot = styled.div`
  display: flex;
  flex: none;

  > button {
    height: 40px;
    padding: 0 14px;
    border-color: ${COLORS.rdBorder};
    background: ${COLORS.surface};
    font-family: inherit;

    > span:first-child {
      color: ${COLORS.rdTextSecondary};
    }

    > span:nth-child(2) {
      color: ${COLORS.rdTextInk};
    }
  }
`;

const TabList = styled.div`
  display: flex;
  gap: 28px;
  overflow-x: auto;
  border-bottom: 1px solid ${COLORS.rdBorder};
`;

const TabButton = styled.button<{ $active: boolean }>`
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0;
  border: none;
  border-bottom: 2px solid
    ${({ $active }) => ($active ? COLORS.rdAccent : "transparent")};
  background: none;
  color: ${({ $active }) =>
    $active ? COLORS.rdTextInk : COLORS.rdTextSecondary};
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  cursor: pointer;
`;

const countTones = {
  active: { background: COLORS.rdTintNeutral, color: COLORS.rdTextMuted },
  accent: { background: COLORS.rdAccentTint, color: COLORS.rdAccent },
  neutral: { background: COLORS.rdTintNeutral, color: COLORS.rdTextBody },
};

const Count = styled.span<{ $tone: keyof typeof countTones }>`
  padding: 1px 8px;
  border-radius: 999px;
  background: ${({ $tone }) => countTones[$tone].background};
  color: ${({ $tone }) => countTones[$tone].color};
  font-size: 13px;
  font-weight: 400;
  line-height: 18px;
`;

const Results = styled.div`
  display: flex;
  flex-direction: column;
`;

const Callout = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
  padding: 12px 14px;
  border-radius: 12px;
  background: ${COLORS.rdCalloutTint};
  color: ${COLORS.rdTextInk};
  font-size: 13.5px;
  font-weight: 500;
  line-height: normal;
`;

const CalloutAction = styled.button`
  flex: none;
  padding: 0;
  border: none;
  background: none;
  color: ${COLORS.rdCalloutText};
  font: inherit;
  cursor: pointer;
`;

const Pagination = styled.nav`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const PageStatus = styled.p`
  flex: 1;
  margin: 0;
  color: ${COLORS.rdTextSecondary};
  font-size: 13px;
  line-height: 18px;
`;

const PageButton = styled.button`
  display: flex;
  align-items: center;
  height: 32px;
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

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;
