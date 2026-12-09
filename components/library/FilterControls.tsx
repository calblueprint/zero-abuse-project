"use client";

import type {
  FilterChip as AppliedFilterChip,
  FilterCategory,
} from "@/lib/library/filters";
import type { ReactNode } from "react";
import { useState } from "react";
import styled from "styled-components";
import CloseIcon from "@/assets/icons/close.svg";
import COLORS from "@/styles/colors";
import { ChevronIcon, CONTROL_BORDER } from "./styles";

export function FilterGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <FilterGroupWrap>
      <FilterLabel>{label}</FilterLabel>
      {children}
    </FilterGroupWrap>
  );
}
export function FilterOptions({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
}) {
  return (
    <FilterGroup label={label}>
      <ChipGroup>
        {options.map(value => (
          <FilterChip
            $active={selected.includes(value)}
            aria-pressed={selected.includes(value)}
            key={value}
            onClick={() => onToggle(value)}
            type="button"
          >
            {value}
          </FilterChip>
        ))}
      </ChipGroup>
    </FilterGroup>
  );
}
export function ExpandableFilter({
  label,
  options,
  selected,
  onToggle,
  optionLabel = value => value,
}: {
  label: string;
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  optionLabel?: (value: string) => string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <MoreFilterRow>
      <button
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        type="button"
      >
        <span>{label}</span>
        <span>{selected.length ? `${selected.length} selected` : "Any"}</span>
        <ChevronIcon />
      </button>
      {open && (
        <ChipGroup>
          {options.map(value => (
            <FilterChip
              $active={selected.includes(value)}
              aria-pressed={selected.includes(value)}
              key={value}
              onClick={() => onToggle(value)}
              type="button"
            >
              {optionLabel(value)}
            </FilterChip>
          ))}
        </ChipGroup>
      )}
    </MoreFilterRow>
  );
}

const FilterGroupWrap = styled.div`
  display: grid;
  gap: 8px;
`;
const FilterLabel = styled.span`
  color: ${COLORS.mutedText};
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
`;
export const ChipGroup = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;
export const FilterChip = styled.button<{ $active: boolean }>`
  height: 30px;
  border: ${p => (p.$active ? `1px solid ${COLORS.actionNavy}` : `1px solid ${CONTROL_BORDER}`)};
  border-radius: 999px;
  background: ${p => (p.$active ? COLORS.actionNavy : COLORS.surface)};
  padding: 0 12px;
  color: ${p => (p.$active ? "#fff" : COLORS.inkText)};
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
  cursor: pointer;
`;
export const DateInputs = styled.div`
  display: flex;
  gap: 6px;
  input {
    min-width: 0;
    width: 50%;
    height: 32px;
    border: 1px solid ${CONTROL_BORDER};
    border-radius: 8px;
    padding: 0 8px;
    color: ${COLORS.inkText};
    font-family: inherit;
    font-size: 12px;
    font-weight: 400;
    line-height: 16px;
  }
`;
export const MoreFilters = styled.div`
  overflow: hidden;
  border-radius: 12px;
  background: #f8fafc;
`;
const MoreFilterRow = styled.div`
  border-bottom: 1px solid #e8edf2;
  &:last-child {
    border-bottom: 0;
  }
  > button {
    display: flex;
    width: 100%;
    height: 40px;
    align-items: center;
    gap: 8px;
    border: 0;
    background: transparent;
    padding: 0 14px;
    color: ${COLORS.inkText};
    font-family: inherit;
    font-size: 14px;
    font-weight: 400;
    line-height: 20px;
    text-align: left;
    cursor: pointer;
  }
  > button span:nth-child(2) {
    margin-left: auto;
    color: ${COLORS.mutedText};
    font-size: 13px;
  }
  ${ChipGroup} {
    padding: 0 14px 12px;
  }
`;

export const ClearButton = styled.button`
  text-decoration: none;
  margin-left: auto;
  border: 0;
  background: transparent;
  color: ${COLORS.mutedText};
  font-family: inherit;
  font-size: 13px;
  font-weight: 400;
  line-height: 18px;
  cursor: pointer;
`;

export function FilterChips({
  chips,
  onRemove,
  onClearAll,
}: {
  chips: AppliedFilterChip[];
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
            <Cross aria-hidden="true" />
          </RemoveButton>
        </Chip>
      ))}
      <ClearAll type="button" onClick={onClearAll}>
        Clear all
      </ClearAll>
    </ChipRow>
  );
}

export function NoResults({
  title,
  description,
  removeLabel,
  onRemove,
  onClearAll,
}: {
  title: string;
  description: string;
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

const Cross = styled.span`
  width: 12px;
  height: 12px;
  background: ${COLORS.rdAccent};
  mask: url(${CloseIcon.src}) center / contain no-repeat;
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
