"use client";

import type { IntelligenceFilters } from "@/lib/library/filters";
import type { EmergingPattern } from "@/lib/library/pattern-filters";
import type { LibraryFilters } from "@/lib/research-library/filters";
import type { LibraryRow, LibraryView } from "@/lib/research-library/rows";
import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styled from "styled-components";
import { recordPatternVisit } from "@/app/(authenticated)/(approved)/library/actions";
import PatternCard from "@/components/library/PatternCard";
import COLORS from "@/styles/colors";
import { onest } from "@/styles/fonts";
import LibraryPanel from "./LibraryPanel";

const views = [
  { value: "patterns", label: "Patterns" },
  { value: "incidents", label: "Incidents" },
] as const;

function libraryHref(view: LibraryView, search = "") {
  const params = new URLSearchParams();
  if (view === "incidents") params.set("view", "items");
  if (search) params.set("q", search);
  return params.size ? `/library?${params}` : "/library";
}

export default function ResearchLibraryView({
  view,
  rows,
  openedPattern,
  newPatternsOnly,
  initialSearch,
  initialSort,
  initialFilters,
  now,
}: {
  view: LibraryView;
  rows: LibraryRow[];
  openedPattern?: EmergingPattern;
  newPatternsOnly?: boolean;
  initialSearch: string;
  initialSort: IntelligenceFilters["sort"];
  initialFilters: LibraryFilters;
  now: string;
}) {
  const router = useRouter();
  const openedPatternId = openedPattern?.id;
  useEffect(() => {
    if (openedPatternId) {
      void recordPatternVisit(openedPatternId).catch(error =>
        console.error("Unable to record pattern visit", error),
      );
    }
  }, [openedPatternId]);

  return (
    <Root className={onest.className}>
      <Header>
        <Eyebrow>Research library</Eyebrow>
        <ViewSwitch as="nav" aria-label="Library view">
          {views.map(option => (
            <ViewButton
              key={option.value}
              href={libraryHref(option.value)}
              aria-current={option.value === view ? "page" : undefined}
              $active={option.value === view}
            >
              <ViewLabel>{option.label}</ViewLabel>
              {option.value === view && !openedPattern && (
                <ViewCount>
                  {rows.filter(row => !row.archived).length}
                </ViewCount>
              )}
            </ViewButton>
          ))}
        </ViewSwitch>
      </Header>
      {(openedPattern || newPatternsOnly) && (
        <Link href="/library">Back to all patterns</Link>
      )}
      {openedPattern ? (
        <PatternCard pattern={openedPattern} />
      ) : (
        <LibraryPanel
          view={view}
          rows={rows}
          initialFilters={initialFilters}
          initialSearch={initialSearch}
          initialSort={initialSort}
          onSearchOtherView={query =>
            router.push(
              libraryHref(
                view === "patterns" ? "incidents" : "patterns",
                query,
              ),
            )
          }
          now={now}
        />
      )}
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

const ViewSwitch = styled.div`
  display: flex;
  align-items: baseline;
  gap: 28px;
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
