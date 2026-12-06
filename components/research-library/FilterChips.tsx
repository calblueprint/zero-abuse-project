"use client";

import type {
  FilterCategory,
  FilterChip,
} from "@/lib/research-library/filters";
import Image from "next/image";
import styled from "styled-components";
import RemoveIcon from "@/assets/icons/research-library/filters/remove.svg";
import COLORS from "@/styles/colors";

/** Applied filters under the toolbar; × removes one, "Clear all" removes all. */
export function FilterChips({
  chips,
  onRemove,
  onClearAll,
}: {
  chips: FilterChip[];
  onRemove: (category: FilterCategory) => void;
  onClearAll: () => void;
}) {
  if (!chips.length) return null;
  return (
    <ChipRow aria-label="Applied filters">
      {chips.map(chip => (
        <Chip key={chip.category}>
          <span>{chip.label}:</span>
          <ChipValue>{chip.value}</ChipValue>
          <RemoveButton
            type="button"
            aria-label={`Remove ${chip.label.toLowerCase()} filter`}
            onClick={() => onRemove(chip.category)}
          >
            <Image src={RemoveIcon} alt="" width={12} height={12} />
          </RemoveButton>
        </Chip>
      ))}
      <ClearAll type="button" onClick={onClearAll}>
        Clear all
      </ClearAll>
    </ChipRow>
  );
}

/** Shown when the filters leave nothing; offers to drop the likeliest culprit. */
export function NoResults({
  title,
  description,
  removeLabel,
  onRemove,
  onClearAll,
}: {
  title: string;
  description: string;
  /** e.g. "Location"; omitted when no single filter brings results back. */
  removeLabel?: string;
  onRemove: () => void;
  onClearAll: () => void;
}) {
  return (
    <Empty role="status">
      <EmptyTitle>{title}</EmptyTitle>
      <EmptyText>{description}</EmptyText>
      <Actions>
        {removeLabel && (
          <PrimaryAction type="button" onClick={onRemove}>
            Remove {removeLabel}
          </PrimaryAction>
        )}
        <QuietAction type="button" onClick={onClearAll}>
          Clear all filters
        </QuietAction>
      </Actions>
    </Empty>
  );
}

const ChipRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

const Chip = styled.span`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px 7px 14px;
  border-radius: 999px;
  background: ${COLORS.rdAccentTint};
  color: ${COLORS.rdAccent};
  font-size: 13.5px;
  font-weight: 500;
  line-height: normal;
  white-space: nowrap;
`;

const ChipValue = styled.span`
  font-weight: 600;
`;

const RemoveButton = styled.button`
  display: flex;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
`;

const ClearAll = styled.button`
  padding: 0;
  border: none;
  background: none;
  color: ${COLORS.rdTextQuiet};
  font: inherit;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
`;

const Empty = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 72px 24px;
  border: 1px solid ${COLORS.rdEmptyBorder};
  border-radius: 16px;
  text-align: center;
`;

const EmptyTitle = styled.p`
  margin: 0;
  color: ${COLORS.rdTextInk};
  font-size: 16px;
  font-weight: 500;
  line-height: normal;
`;

const EmptyText = styled.p`
  margin: 0;
  color: ${COLORS.rdTextSubtle};
  font-size: 13.5px;
  line-height: normal;
`;

const Actions = styled.div`
  display: flex;
  gap: 8px;
  padding-top: 12px;
`;

const PrimaryAction = styled.button`
  padding: 4px 10px;
  border: none;
  border-radius: 8px;
  background: ${COLORS.rdActionTint};
  color: ${COLORS.rdActionText};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
`;

const QuietAction = styled.button`
  padding: 4px 6px;
  border: none;
  border-radius: 8px;
  background: none;
  color: ${COLORS.rdTextBody};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
`;
