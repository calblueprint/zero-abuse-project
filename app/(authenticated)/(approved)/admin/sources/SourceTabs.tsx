"use client";

import type { SourceTab } from "./view";
import styled from "styled-components";
import { TabButton, TabRow } from "@/components/Tabs";
import COLORS from "@/styles/colors";
import { SOURCE_TABS } from "./view";

export const TAB_LABELS: Record<SourceTab, string> = {
  all: "All",
  "crawl-health": "Crawl health",
  paused: "Paused",
};

type SourceTabsProps = {
  selected: SourceTab;
  counts: Record<SourceTab, number>;
  onSelect: (tab: SourceTab) => void;
};

export default function SourceTabs({
  selected,
  counts,
  onSelect,
}: SourceTabsProps) {
  return (
    <Tabs aria-label="Source status">
      {SOURCE_TABS.map(tab => {
        const isSelected = tab === selected;

        return (
          <Tab
            key={tab}
            type="button"
            aria-pressed={isSelected}
            $selected={isSelected}
            onClick={() => onSelect(tab)}
          >
            {TAB_LABELS[tab]}
            <Count $tab={tab}>{counts[tab]}</Count>
          </Tab>
        );
      })}
    </Tabs>
  );
}

const Count = styled.span<{ $tab: SourceTab }>`
  padding: 1px 8px;
  border-radius: 999px;
  background: ${({ $tab }) => ($tab === "crawl-health" ? COLORS.aiTint : COLORS.tintNeutral)};
  color: ${({ $tab }) => ($tab === "crawl-health" ? COLORS.aiText : COLORS.mutedText)};
  font-size: 13px;
  font-weight: 400;
  line-height: 18px;
`;

const Tabs = styled(TabRow)`
  border-color: #e4e4e7;
`;
const Tab = styled(TabButton)`
  border-bottom-color: ${({ $selected }) => ($selected ? "#2563eb" : "transparent")};
  color: ${({ $selected }) => ($selected ? "#18181b" : "#71717a")};
  font-size: 13px;
  font-weight: 400;
  &:hover {
    color: #18181b;
  }
`;
