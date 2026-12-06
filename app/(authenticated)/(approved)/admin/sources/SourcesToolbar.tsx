"use client";

import type { SourceSort, SourceView } from "./view";
import { useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import SearchIcon from "@/assets/icons/search.svg";
import SlidersIcon from "@/assets/icons/sliders.svg";
import CheckedIcon from "@/assets/icons/sources-filter-checked.svg";
import RemoveIcon from "@/assets/icons/sources-filter-remove.svg";
import SelectMenu from "@/components/SelectMenu";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import COLORS from "@/styles/colors";
import { popoverSurface } from "@/styles/popover";
import { CREDIBILITY_LABELS, SOURCE_TIERS, SOURCE_TYPES } from "./validation";
import { SORT_LABELS, SOURCE_SORTS, SOURCE_STATUSES } from "./view";

type Filters = Pick<SourceView, "tiers" | "types" | "statuses">;

type SourcesToolbarProps = {
  view: SourceView;
  onChange: (patch: Partial<SourceView>) => void;
  // How many rows the current tab would show with these filters.
  countWith: (filters: Filters) => number;
};

const statusLabel = (status: SourceView["statuses"][number]) =>
  status === "not-crawled"
    ? "Not crawled yet"
    : status[0].toUpperCase() + status.slice(1);

const SORT_OPTIONS = SOURCE_SORTS.map(sort => ({
  value: sort,
  label: SORT_LABELS[sort],
}));

export default function SourcesToolbar({
  view,
  onChange,
  countWith,
}: SourcesToolbarProps) {
  return (
    <>
      <Toolbar>
        <SearchBox role="search">
          <Image src={SearchIcon} alt="" width={20} height={20} />
          <SearchInput
            type="search"
            aria-label="Search sources"
            placeholder="Search sources"
            value={view.q}
            onChange={event => onChange({ q: event.target.value })}
            onKeyDown={event => {
              if (event.key === "Escape" && view.q) {
                event.preventDefault();
                onChange({ q: "" });
              }
            }}
          />
        </SearchBox>
        <FiltersMenu
          applied={{
            tiers: view.tiers,
            types: view.types,
            statuses: view.statuses,
          }}
          onApply={onChange}
          countWith={countWith}
        />

        <SelectMenu
          variant="pill"
          pillLabel="Sort"
          options={SORT_OPTIONS}
          value={view.sort}
          onChange={sort => onChange({ sort: sort as SourceSort })}
        />
      </Toolbar>
      {(view.statuses.length > 0 ||
        view.types.length > 0 ||
        view.tiers.length > 0) && (
        <AppliedFilters>
          {view.statuses.length > 0 && (
            <AppliedChip
              type="button"
              aria-label="Remove Status filter"
              onClick={() => onChange({ statuses: [] })}
            >
              <span>Status:</span>
              <strong>{view.statuses.map(statusLabel).join(", ")}</strong>
              <Image src={RemoveIcon} alt="" width={12} height={12} />
            </AppliedChip>
          )}
          {view.types.length > 0 && (
            <AppliedChip
              type="button"
              aria-label="Remove Type filter"
              onClick={() => onChange({ types: [] })}
            >
              <span>Type:</span>
              <strong>{view.types.join(", ")}</strong>
              <Image src={RemoveIcon} alt="" width={12} height={12} />
            </AppliedChip>
          )}
          {view.tiers.length > 0 && (
            <AppliedChip
              type="button"
              aria-label="Remove Credibility filter"
              onClick={() => onChange({ tiers: [] })}
            >
              <span>Credibility:</span>
              <strong>
                {view.tiers.map(tier => CREDIBILITY_LABELS[tier]).join(", ")}
              </strong>
              <Image src={RemoveIcon} alt="" width={12} height={12} />
            </AppliedChip>
          )}
          <ClearAll
            type="button"
            onClick={() => onChange({ statuses: [], types: [], tiers: [] })}
          >
            Clear all
          </ClearAll>
        </AppliedFilters>
      )}
    </>
  );
}

// Keeps selections in the order they're listed, for stable URLs.
function toggle<T extends string>(all: readonly T[], selected: T[], value: T) {
  return all.filter(item =>
    item === value ? !selected.includes(item) : selected.includes(item),
  );
}

type FiltersMenuProps = {
  applied: Filters;
  onApply: (filters: Filters) => void;
  countWith: (filters: Filters) => number;
};

function FiltersMenu({ applied, onApply, countWith }: FiltersMenuProps) {
  const popover = useAnchoredPopover({ align: "end", offset: 8 });
  const [selectedCategory, setSelectedCategory] = useState<
    "Status" | "Type" | "Credibility"
  >("Status");
  const appliedCount =
    Number(applied.tiers.length > 0) +
    Number(applied.types.length > 0) +
    Number(applied.statuses.length > 0);

  return (
    <>
      <FiltersButton
        {...popover.anchorProps}
        type="button"
        aria-expanded={popover.isOpen}
        aria-label="Filters"
      >
        <Image src={SlidersIcon} alt="" width={16} height={16} />
        Filters
        {appliedCount > 0 && <AppliedCount>{appliedCount}</AppliedCount>}
      </FiltersButton>
      <Panel {...popover.popoverProps} role="dialog" aria-label="Filters">
        <Categories>
          {(["Status", "Type", "Credibility"] as const).map(category => (
            <CategoryButton
              type="button"
              key={category}
              $selected={category === selectedCategory}
              aria-pressed={category === selectedCategory}
              onClick={() => setSelectedCategory(category)}
            >
              {category}
            </CategoryButton>
          ))}
        </Categories>
        <Options>
          <OptionHeader>
            {selectedCategory}
            <ClearAll
              type="button"
              onClick={() =>
                onApply({
                  ...applied,
                  [selectedCategory === "Status"
                    ? "statuses"
                    : selectedCategory === "Type"
                      ? "types"
                      : "tiers"]: [],
                })
              }
            >
              Clear
            </ClearAll>
          </OptionHeader>
          {selectedCategory === "Status" &&
            SOURCE_STATUSES.map(status => (
              <Option key={status}>
                <input
                  type="checkbox"
                  checked={applied.statuses.includes(status)}
                  onChange={() =>
                    onApply({
                      ...applied,
                      statuses: toggle(
                        SOURCE_STATUSES,
                        applied.statuses,
                        status,
                      ),
                    })
                  }
                />
                {statusLabel(status)}
                <OptionCount>
                  {countWith({ ...applied, statuses: [status] })}
                </OptionCount>
              </Option>
            ))}
          {selectedCategory === "Type" &&
            SOURCE_TYPES.map(type => (
              <Option key={type}>
                <input
                  type="checkbox"
                  checked={applied.types.includes(type)}
                  onChange={() =>
                    onApply({
                      ...applied,
                      types: toggle(SOURCE_TYPES, applied.types, type),
                    })
                  }
                />
                {type}
                <OptionCount>
                  {countWith({ ...applied, types: [type] })}
                </OptionCount>
              </Option>
            ))}
          {selectedCategory === "Credibility" &&
            SOURCE_TIERS.map(tier => (
              <Option key={tier}>
                <input
                  type="checkbox"
                  checked={applied.tiers.includes(tier)}
                  onChange={() =>
                    onApply({
                      ...applied,
                      tiers: toggle(SOURCE_TIERS, applied.tiers, tier),
                    })
                  }
                />
                {CREDIBILITY_LABELS[tier]}
                <OptionCount>
                  {countWith({ ...applied, tiers: [tier] })}
                </OptionCount>
              </Option>
            ))}
        </Options>
      </Panel>
    </>
  );
}

const Toolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

const SearchBox = styled.div`
  display: flex;
  flex: 1 1 480px;
  align-items: center;
  gap: 10px;
  min-width: 200px;
  height: 40px;
  padding: 0 16px;
  border: 1px solid ${COLORS.borderControl};
  border-radius: 999px;
  background: ${COLORS.surface};

  &:focus-within {
    border-color: ${COLORS.actionNavy};
    box-shadow: 0 0 0 0.5px ${COLORS.actionNavy};
  }
`;

const SearchInput = styled.input`
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: ${COLORS.inkText};
  font: inherit;
  font-size: 14px;
  line-height: 20px;

  &::placeholder {
    color: ${COLORS.mutedText};
  }

  &::-webkit-search-cancel-button {
    appearance: none;
  }
`;

const FiltersButton = styled.button`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 12px 0 14px;
  border: 1px solid #e4e4e7;
  border-radius: 999px;
  background: ${COLORS.surface};
  color: ${COLORS.inkText};
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  cursor: pointer;
`;

const AppliedCount = styled.span`
  padding: 1px 6px;
  border-radius: 999px;
  background: #eaf1fe;
  color: #1d5bd8;
  font-size: 12px;
  line-height: 16px;
`;

const Panel = styled.div`
  ${popoverSurface}
  width: 502px;
  max-width: calc(100vw - 24px);
  padding: 0;
  border: 1px solid #e4e4e7;
  border-radius: 10px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  transform: translateX(11px);

  @media (max-width: 600px) {
    transform: none;
  }

  &:popover-open {
    display: flex;
    align-items: stretch;
  }
`;

const ClearAll = styled.button`
  padding: 0;
  border: none;
  background: none;
  color: #52525b;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
  cursor: pointer;

  &:hover {
    color: ${COLORS.inkText};
  }
`;

const Categories = styled.div`
  display: flex;
  flex-direction: column;
  flex: 0 0 180px;
  gap: 2px;
  width: 180px;
  padding: 8px;
  background: #fafafa;
  border-right: 1px solid #f0f0f2;
`;
const CategoryButton = styled.button<{ $selected: boolean }>`
  padding: 9px 12px;
  border: ${({ $selected }) => ($selected ? "1px solid #e9e9ec" : "0")};
  border-radius: 10px;
  background: ${({ $selected }) => ($selected ? "#fff" : "transparent")};
  color: #18181b;
  font: inherit;
  font-size: 13.5px;
  font-weight: ${({ $selected }) => ($selected ? 500 : 400)};
  line-height: 17px;
  text-align: left;
  cursor: pointer;

  &:hover:not([aria-pressed="true"]),
  &:focus-visible {
    background: #f4f4f5;
  }
`;
const Options = styled.div`
  flex: 1;
  min-width: 0;
  padding: 8px;
`;
const OptionHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 29px;
  padding: 6px 10px;
  color: #18181b;
  font-size: 13.5px;
  font-weight: 600;
`;
const Option = styled.label`
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 35px;
  padding: 8px 10px;
  border-radius: 10px;
  color: #18181b;
  font-size: 13.5px;
  line-height: 17px;
  cursor: pointer;

  &:hover,
  &:focus-within {
    background: #f4f4f5;
  }

  input {
    appearance: none;
    flex: 0 0 16px;
    width: 16px;
    height: 16px;
    margin: 0;
    border: 1.25px solid #d4d4d8;
    border-radius: 5px;
    background: #fff;
    cursor: pointer;
  }

  input:checked {
    border: 0;
    background: url(${CheckedIcon.src}) center / 16px 16px no-repeat;
  }

  input:focus-visible {
    outline: 2px solid #1d5bd8;
    outline-offset: 2px;
  }
`;

const OptionCount = styled.span`
  margin-left: auto;
  color: #a1a1aa;
  font-size: 12.5px;
  line-height: 16px;
`;

const AppliedFilters = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-height: 31px;
  margin-top: 12px;
`;
const AppliedChip = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 31px;
  padding: 7px 10px 7px 14px;
  border: 0;
  border-radius: 999px;
  background: #eaf1fe;
  color: #1d5bd8;
  font: inherit;
  font-size: 13.5px;
  line-height: 17px;
  cursor: pointer;

  span {
    font-weight: 500;
  }
  strong {
    font-weight: 600;
  }
  &:hover {
    background: #dce8ff;
  }
`;
