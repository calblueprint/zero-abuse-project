"use client";

import type { LibraryRow, LibrarySection } from "@/lib/library/rows";
import type { KeyboardEvent } from "react";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import styled from "styled-components";
import AtlasIcon from "@/components/AtlasIcon";
import { matchesSearch, splitMatch } from "@/lib/library/rows";
import COLORS from "@/styles/colors";
import { SearchIcon } from "./styles";

const SUGGESTION_COUNT = 3;
const NOUNS: Record<
  LibrarySection,
  { one: string; many: string; title: string }
> = {
  patterns: { one: "pattern", many: "patterns", title: "Patterns" },
  incidents: { one: "incident", many: "incidents", title: "Incidents" },
};
const OTHER: Record<LibrarySection, LibrarySection> = {
  patterns: "incidents",
  incidents: "patterns",
};

export default function LibrarySearch({
  view,
  rows,
  value,
  onSearch,
  onSearchOtherView,
}: {
  view: LibrarySection;
  rows: LibraryRow[];
  value: string;
  onSearch: (query: string) => void;
  onSearchOtherView: (query: string) => void;
}) {
  const router = useRouter();
  const listId = useId();
  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const noun = NOUNS[view];
  const other = NOUNS[OTHER[view]];
  const query = draft.trim();

  const matches = query ? rows.filter(row => matchesSearch(row, query)) : [];
  const suggestions = matches.slice(0, SUGGESTION_COUNT);
  const showPanel = open && query.length > 0 && query !== value.trim();

  const options = [
    ...suggestions.map(row => ({ key: row.id, run: () => openRow(row) })),
    { key: "see-all", run: () => apply(query) },
    { key: "other", run: () => onSearchOtherView(query) },
  ];

  function apply(next: string) {
    setDraft(next);
    setOpen(false);
    onSearch(next);
  }

  function openRow(row: LibraryRow) {
    setOpen(false);
    router.push(row.href);
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (showPanel) options[active]?.run();
      else apply(query);
      return;
    }
    if (!showPanel) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((active + step + options.length) % options.length);
    }
  };

  const resetActive = () => setActive(suggestions.length);

  return (
    <Wrap>
      <Field $focused={showPanel}>
        <SearchIconSlot>
          <AtlasIcon name="search-large" />
        </SearchIconSlot>
        <Input
          type="search"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-activedescendant={
            showPanel ? `${listId}-${options[active]?.key}` : undefined
          }
          aria-autocomplete="list"
          placeholder={`Search ${noun.many}`}
          aria-label={`Search ${noun.many}`}
          value={draft}
          onFocus={() => {
            setOpen(true);
            resetActive();
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          onChange={event => {
            setDraft(event.target.value);
            setOpen(true);
            setActive(
              Math.min(
                SUGGESTION_COUNT,
                rows.filter(row => matchesSearch(row, event.target.value))
                  .length,
              ),
            );
            if (!event.target.value.trim() && value) onSearch("");
          }}
        />
      </Field>
      {showPanel && (
        <Panel
          id={listId}
          role="listbox"
          aria-label={`${noun.title} matching ${query}`}
          // Keep focus in the input while clicking an option.
          onMouseDown={event => event.preventDefault()}
        >
          {suggestions.length > 0 && <Label>{noun.title}</Label>}
          {suggestions.map((row, index) => {
            const [before, match, after] = splitMatch(row.title, query);
            return (
              <Option
                key={row.id}
                id={`${listId}-${row.id}`}
                role="option"
                aria-selected={active === index}
                $active={active === index}
                onMouseEnter={() => setActive(index)}
                onClick={() => openRow(row)}
              >
                <IconSlot>
                  {row.kind === "pattern" && (
                    <AtlasIcon name="pattern" size={16} color={COLORS.aiText} />
                  )}
                </IconSlot>
                <OptionText>
                  {before}
                  <strong>{match}</strong>
                  {after}
                </OptionText>
                <Hint>
                  {row.kind === "pattern" ? row.tag.label : row.detail.primary}
                </Hint>
              </Option>
            );
          })}
          {suggestions.length > 0 && <Divider />}
          {[
            {
              key: "see-all",
              label:
                matches.length > 0
                  ? `See all ${matches.length} ${matches.length === 1 ? noun.one : noun.many} for “${query}”`
                  : `No ${noun.many} match “${query}”`,
              run: () => apply(query),
              enter: true,
            },
            {
              key: "other",
              label: `Search ${other.many} for “${query}”`,
              run: () => onSearchOtherView(query),
            },
          ].map((option, index) => {
            const position = suggestions.length + index;
            return (
              <Option
                key={option.key}
                id={`${listId}-${option.key}`}
                role="option"
                aria-selected={active === position}
                $active={active === position}
                onMouseEnter={() => setActive(position)}
                onClick={option.run}
              >
                <IconSlot>
                  <SearchIcon size={16} />
                </IconSlot>
                <OptionText>{option.label}</OptionText>
                {option.enter && <Key>Enter</Key>}
              </Option>
            );
          })}
        </Panel>
      )}
    </Wrap>
  );
}

export function SearchElsewhere({
  view,
  onClick,
}: {
  view: LibrarySection;
  onClick: () => void;
}) {
  return (
    <Elsewhere>
      <span>Looking for {NOUNS[OTHER[view]].many} too?</span>
      <ElsewhereLink type="button" onClick={onClick}>
        Search everywhere
      </ElsewhereLink>
    </Elsewhere>
  );
}

const Wrap = styled.div`
  position: relative;
  flex: 1;
  min-width: 0;
`;

const SearchIconSlot = styled.span`
  flex: none;
  width: 18px;
  height: 18px;
  color: ${COLORS.rdTextSecondary};
`;

const Field = styled.label<{ $focused: boolean }>`
  display: flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  padding: 0 14px;
  border: 1px solid ${COLORS.rdBorderStrong};
  border-radius: 999px;
  background: ${COLORS.surface};
  filter: drop-shadow(0 1px 1px rgba(23, 23, 28, 0.05));

  &:focus-within {
    border-color: ${COLORS.rdFocusBorder};
    box-shadow: 0 0 0 3px rgba(29, 91, 216, 0.14);
  }
`;

const Input = styled.input`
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

const Panel = styled.div`
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  left: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  padding: 6px;
  border: 1px solid ${COLORS.rdBorder};
  border-radius: 10px;
  background: ${COLORS.surface};
  filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.08));
`;

const Label = styled.p`
  margin: 0;
  padding: 10px 12px 6px;
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  font-weight: 500;
  line-height: normal;
`;

const Option = styled.div<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 12px;
  border-radius: 10px;
  background: ${({ $active }) => ($active ? COLORS.rdTintNeutral : "transparent")};
  cursor: pointer;
`;

const IconSlot = styled.span`
  display: flex;
  flex: none;
  width: 16px;
  height: 16px;
`;

const OptionText = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  line-height: normal;
  text-overflow: ellipsis;
  white-space: nowrap;

  strong {
    font-weight: 600;
  }
`;

const Hint = styled.span`
  flex: none;
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  line-height: normal;
`;

const Key = styled.kbd`
  flex: none;
  padding: 2px 6px;
  border-radius: 6px;
  background: ${COLORS.rdTintNeutral};
  color: ${COLORS.rdTextSubtle};
  font: inherit;
  font-size: 11.5px;
  font-weight: 500;
  line-height: normal;
`;

const Divider = styled.hr`
  width: calc(100% - 24px);
  height: 1px;
  margin: 6px 12px;
  border: none;
  background: ${COLORS.rdPanelDivider};
`;

const Elsewhere = styled.p`
  display: flex;
  gap: 6px;
  margin: 0;
  color: ${COLORS.rdTextSubtle};
  font-size: 13.5px;
  line-height: normal;
`;

const ElsewhereLink = styled.button`
  padding: 0;
  border: none;
  background: none;
  color: ${COLORS.rdAccent};
  font: inherit;
  font-weight: 500;
  cursor: pointer;
`;
