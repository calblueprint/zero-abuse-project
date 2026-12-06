"use client";

import type {
  FilterCategory,
  LibraryFilters,
} from "@/lib/research-library/filters";
import type { LocationTreeNode } from "@/lib/research-library/locations";
import type { LibraryRow, LibraryView } from "@/lib/research-library/rows";
import type { CountFor } from "./FilterOptions";
import { useLayoutEffect, useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import DotIcon from "@/assets/icons/research-library/filters/dot.svg";
import SlidersIcon from "@/assets/icons/research-library/sliders.svg";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import {
  activeCategories,
  CATEGORIES,
  CATEGORY_LABELS,
  clearCategory,
  isCategoryActive,
} from "@/lib/research-library/filters";
import COLORS from "@/styles/colors";
import { popoverSurface } from "@/styles/popover";
import {
  DateOptions,
  ListOptions,
  LocationOptions,
  TopicOptions,
} from "./FilterOptions";

type FilterPanelProps = {
  view: LibraryView;
  rows: LibraryRow[];
  filters: LibraryFilters;
  onChange: (filters: LibraryFilters) => void;
  countFor: CountFor;
  locationTree: Map<string, LocationTreeNode>;
};

/** The Filters button and its panel: categories on the left, options right. */
export default function FilterPanel({
  view,
  rows,
  filters,
  onChange,
  countFor,
  locationTree,
}: FilterPanelProps) {
  const popover = useAnchoredPopover({ align: "end", offset: 8 });
  const categories = CATEGORIES[view];
  const [category, setCategory] = useState<FilterCategory>(categories[0]);
  const activeCount = activeCategories(filters, view).length;

  // The panel is placed when it opens; keep its right edge under the button
  // when switching to a category with a wider options column.
  useLayoutEffect(() => {
    const anchor = popover.anchorRef.current;
    const panel = document.getElementById(popover.id);
    if (!popover.isOpen || !anchor || !panel) return;
    const left = anchor.getBoundingClientRect().right - panel.offsetWidth;
    panel.style.left = `${Math.max(0, left)}px`;
  }, [category, popover.isOpen, popover.anchorRef, popover.id]);

  const optionsProps = { view, rows, filters, onChange, countFor };

  return (
    <>
      <Trigger {...popover.anchorProps} type="button" aria-haspopup="dialog">
        <Image src={SlidersIcon} alt="" width={16} height={16} />
        Filters
        {activeCount > 0 && (
          <Badge aria-label={`${activeCount} applied`}>{activeCount}</Badge>
        )}
      </Trigger>
      <Panel {...popover.popoverProps} role="dialog" aria-label="Filters">
        <Categories role="tablist" aria-orientation="vertical">
          {categories.map(option => (
            <CategoryButton
              key={option}
              type="button"
              role="tab"
              aria-selected={category === option}
              $active={category === option}
              onClick={() => setCategory(option)}
            >
              {CATEGORY_LABELS[option]}
              {isCategoryActive(filters, option) && (
                <Image src={DotIcon} alt="(applied)" width={6} height={6} />
              )}
            </CategoryButton>
          ))}
        </Categories>
        {/* Options mount while open: they read the browser's recent topics. */}
        {popover.isOpen && (
          <Options role="tabpanel" $wide={category === "location"}>
            <Header>
              <Title>{CATEGORY_LABELS[category]}</Title>
              <Clear
                type="button"
                disabled={!isCategoryActive(filters, category)}
                onClick={() => onChange(clearCategory(filters, category))}
              >
                Clear
              </Clear>
            </Header>
            {/* key resets each category's search and navigation. */}
            {category === "topic" && (
              <TopicOptions key={view} {...optionsProps} />
            )}
            {category === "date" && (
              <DateOptions key={view} {...optionsProps} />
            )}
            {category === "location" && (
              <LocationOptions {...optionsProps} tree={locationTree} />
            )}
            {(category === "priority" ||
              category === "evidence" ||
              category === "platform" ||
              category === "source") && (
              <ListOptions
                key={category}
                {...optionsProps}
                category={category}
              />
            )}
          </Options>
        )}
      </Panel>
    </>
  );
}

const Trigger = styled.button`
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 12px 0 14px;
  border: 1px solid ${COLORS.rdBorder};
  border-radius: 999px;
  background: ${COLORS.surface};
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  cursor: pointer;
`;

const Badge = styled.span`
  padding: 1px 6px;
  border-radius: 999px;
  background: ${COLORS.rdAccentTint};
  color: ${COLORS.rdAccent};
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
`;

const Panel = styled.div`
  ${popoverSurface}
  max-width: calc(100vw - 24px);
  max-height: min(560px, calc(100vh - 32px));
  border-color: ${COLORS.rdBorder};
  border-radius: 10px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  overflow: hidden;

  &:popover-open {
    display: flex;
    align-items: stretch;
  }
`;

const Categories = styled.div`
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 2px;
  width: 180px;
  padding: 8px;
  border-right: 1px solid ${COLORS.rdPanelDivider};
  background: ${COLORS.rdPanelRail};
`;

const CategoryButton = styled.button<{ $active: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  border: 1px solid
    ${({ $active }) => ($active ? COLORS.rdPanelActiveBorder : "transparent")};
  border-radius: 10px;
  background: ${({ $active }) => ($active ? COLORS.surface : "transparent")};
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 13.5px;
  font-weight: ${({ $active }) => ($active ? 500 : 400)};
  line-height: normal;
  text-align: left;
  cursor: pointer;
`;

const Options = styled.div<{ $wide: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: ${({ $wide }) => ($wide ? "360px" : "340px")};
  max-width: calc(100vw - 24px - 180px);
  padding: 8px;
  overflow-y: auto;
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
`;

const Title = styled.h2`
  margin: 0;
  color: ${COLORS.rdTextInk};
  font-size: 13.5px;
  font-weight: 600;
  line-height: normal;
`;

const Clear = styled.button`
  padding: 0;
  border: none;
  background: none;
  color: ${COLORS.rdTextQuiet};
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;

  &:disabled {
    visibility: hidden;
  }
`;
