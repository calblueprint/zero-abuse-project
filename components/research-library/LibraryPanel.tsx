"use client";

import type {
  FilterCategory,
  LibraryFilters,
} from "@/lib/research-library/filters";
import type { LibraryRow, LibraryView } from "@/lib/research-library/rows";
import { useEffect, useMemo, useState } from "react";
import styled from "styled-components";
import SelectMenu from "@/components/SelectMenu";
import { TabButton, TabRow } from "@/components/Tabs";
import { intelligenceSortOptions } from "@/lib/library/filters";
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
import { matchesSearch } from "@/lib/research-library/rows";
import COLORS from "@/styles/colors";
import { FilterChips, NoResults } from "./FilterChips";
import FilterPanel from "./FilterPanel";
import LibrarySearch, { SearchElsewhere } from "./LibrarySearch";
import LibraryTable from "./LibraryTable";

type Tab = "all" | "new" | "confirmed" | "saved" | "archived";
const supportingItemsSort = "Most supporting accidents";
type Sort =
  (typeof intelligenceSortOptions)[number] | typeof supportingItemsSort;

const PAGE_SIZE = 10;
const SORT_OPTIONS = intelligenceSortOptions.map(value => ({
  value,
  label: value,
}));
const PATTERN_SORT_OPTIONS = [
  ...SORT_OPTIONS,
  { value: supportingItemsSort, label: supportingItemsSort },
];

const NOUNS: Record<LibraryView, { one: string; many: string }> = {
  patterns: { one: "pattern", many: "patterns" },
  incidents: { one: "incident", many: "incidents" },
};

const inTab = (row: LibraryRow, tab: Tab) =>
  tab === "archived"
    ? row.archived
    : !row.archived &&
      (tab === "all" ||
        (tab === "new" && row.isNew) ||
        (tab === "confirmed" && row.reviewStatus === "Confirmed") ||
        (tab === "saved" && row.saved));

export default function LibraryPanel({
  view,
  rows,
  initialFilters,
  initialSearch,
  initialSort,
  onSearchOtherView,
  now,
}: {
  view: LibraryView;
  rows: LibraryRow[];
  initialFilters: LibraryFilters;
  initialSearch: string;
  initialSort: Sort;
  onSearchOtherView: (query: string) => void;
  /** ISO time the server rendered at, so date filters agree on both sides. */
  now: string;
}) {
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState(initialSearch);
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(0);
  const [filters, setFiltersState] = useState(initialFilters);
  const noun = NOUNS[view];
  const referenceDate = useMemo(() => new Date(now), [now]);

  useEffect(() => {
    const url = new URL(window.location.href);
    writeFilterParams(url.searchParams, filters, view);
    if (search) url.searchParams.set("q", search);
    else url.searchParams.delete("q");
    if (sort === "Most recent" || sort === supportingItemsSort)
      url.searchParams.delete("sort");
    else url.searchParams.set("sort", sort);
    if (url.href !== window.location.href) {
      window.history.replaceState(null, "", url);
    }
  }, [filters, search, sort, view]);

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

  const searchedRows = useMemo(
    () => filteredRows.filter(row => matchesSearch(row, search)),
    [filteredRows, search],
  );
  const visibleRows = useMemo(() => {
    const matches = searchedRows.filter(row => inTab(row, tab));
    const direction = sort === "Oldest" ? 1 : -1;
    return matches.sort((a, b) => {
      if (sort === "Title") return a.title.localeCompare(b.title);
      if (sort === supportingItemsSort) {
        return (b.supportingItemCount ?? 0) - (a.supportingItemCount ?? 0);
      }
      if (!a.sortDate || !b.sortDate) {
        return a.sortDate ? -1 : b.sortDate ? 1 : 0;
      }
      return a.sortDate.localeCompare(b.sortDate) * direction;
    });
  }, [searchedRows, tab, sort]);

  const pageCount = Math.max(1, Math.ceil(visibleRows.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount - 1);
  const pageRows = visibleRows.slice(
    activePage * PAGE_SIZE,
    (activePage + 1) * PAGE_SIZE,
  );
  const first = activePage * PAGE_SIZE + 1;
  const last = activePage * PAGE_SIZE + pageRows.length;

  const resetView = () => setPage(0);
  const setFilters = (next: LibraryFilters) => {
    setFiltersState(next);
    resetView();
  };
  const hasFilters = activeCategories(filters, view).length > 0;
  const showNoResults =
    hasFilters && !search.trim() && visibleRows.length === 0;
  const blamed = showNoResults
    ? mostLimitingCategory(
        rows.filter(row => inTab(row, tab)),
        filters,
        view,
        referenceDate,
      )
    : null;
  const tabs: { value: Tab; label: string }[] = [
    { value: "all", label: `All ${noun.many}` },
    {
      value: "new",
      label: view === "patterns" ? "Needs review" : "Recently updated",
    },
    ...(view === "patterns"
      ? ([
          { value: "confirmed", label: "Confirmed" },
          { value: "archived", label: "Archived" },
        ] as const)
      : ([{ value: "saved", label: "Saved" }] as const)),
  ];

  return (
    <>
      <Controls>
        <Toolbar>
          <LibrarySearch
            view={view}
            rows={filteredRows.filter(row => !row.archived)}
            value={search}
            onSearch={query => {
              setSearch(query);
              resetView();
            }}
            onSearchOtherView={onSearchOtherView}
          />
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
              options={
                view === "patterns" ? PATTERN_SORT_OPTIONS : SORT_OPTIONS
              }
              value={sort}
              onChange={value => {
                setSort(value as Sort);
                resetView();
              }}
            />
          </SortSlot>
        </Toolbar>
        {search.trim() && (
          <SearchElsewhere
            view={view}
            onClick={() => onSearchOtherView(search.trim())}
          />
        )}
        <FilterChips
          chips={filterChips(filters, view, labels)}
          onRemove={category => setFilters(clearCategory(filters, category))}
          onClearAll={() => setFilters(emptyFilters())}
        />
      </Controls>

      <StatusTabs as="nav" aria-label={`Filter ${noun.many}`}>
        {tabs.map(option => (
          <StatusTab
            key={option.value}
            type="button"
            aria-pressed={tab === option.value}
            $selected={tab === option.value}
            onClick={() => {
              setTab(option.value);
              resetView();
            }}
          >
            {option.label}
            <Count>
              {searchedRows.filter(row => inTab(row, option.value)).length}
            </Count>
          </StatusTab>
        ))}
      </StatusTabs>

      <Results>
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
        ) : (
          <LibraryTable
            view={view}
            rows={pageRows}
            emptyMessage={
              search.trim()
                ? `No ${noun.many} match “${search.trim()}”.`
                : tab === "saved"
                  ? "No saved incidents."
                  : tab === "archived"
                    ? "No archived patterns."
                    : `No ${noun.many} here yet.`
            }
          />
        )}
      </Results>

      {visibleRows.length > 0 && (
        <Pagination aria-label="Pagination">
          <PageStatus>
            {search.trim() && pageCount === 1
              ? `${visibleRows.length} ${visibleRows.length === 1 ? noun.one : noun.many} match${visibleRows.length === 1 ? "es" : ""} “${search.trim()}”`
              : `${first === 1 ? last : `${first}–${last}`} of ${visibleRows.length}`}
          </PageStatus>
          <PageButton
            type="button"
            disabled={activePage === 0}
            onClick={() => setPage(activePage - 1)}
          >
            Previous
          </PageButton>
          <PageButton
            type="button"
            disabled={activePage >= pageCount - 1}
            onClick={() => setPage(activePage + 1)}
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

const StatusTabs = styled(TabRow)`
  border-bottom-color: ${COLORS.rdBorder};
`;

const StatusTab = styled(TabButton)`
  border-bottom: 2px solid
    ${({ $selected }) => ($selected ? COLORS.rdAccent : "transparent")};
  color: ${({ $selected }) =>
    $selected ? COLORS.rdTextInk : COLORS.rdTextSecondary};

  &:hover {
    color: ${COLORS.rdAccent};
  }
`;

const Count = styled.span`
  padding: 1px 8px;
  border-radius: 999px;
  background: ${COLORS.rdTintNeutral};
  color: ${COLORS.rdTextBody};
  font-size: 13px;
  font-weight: 400;
  line-height: 18px;
`;

const Results = styled.div`
  display: flex;
  flex-direction: column;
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
