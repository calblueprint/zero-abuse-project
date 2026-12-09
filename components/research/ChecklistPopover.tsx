"use client";

import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import COLORS from "@/styles/colors";
import { atlasFieldBox, AtlasTextButton } from "@/styles/controls";
import { popoverSurface } from "@/styles/popover";
import { AddRow } from "./styles";

export type ChecklistOption = { id: string; title: string; meta?: string };

// "+ Add incident" / "+ Add to pattern": search, tick, then Done applies
// only what changed.
export default function ChecklistPopover({
  triggerLabel,
  title,
  placeholder,
  checkedIds,
  search,
  busy,
  newLabel,
  onDone,
}: {
  triggerLabel: string;
  title: string;
  placeholder: string;
  // "New pattern": shown, but creating one isn't built yet.
  newLabel?: string;
  checkedIds: string[];
  search: (query: string) => Promise<ChecklistOption[]>;
  busy: boolean;
  onDone: (add: string[], remove: string[]) => void;
}) {
  const popover = useAnchoredPopover<HTMLButtonElement, HTMLDivElement>();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<ChecklistOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set(checkedIds));
  const searchFn = useRef(search);
  useEffect(() => {
    searchFn.current = search;
  }, [search]);

  // Fresh each time it opens.
  const [wasOpen, setWasOpen] = useState(false);
  if (popover.isOpen !== wasOpen) {
    setWasOpen(popover.isOpen);
    if (popover.isOpen) {
      setQuery("");
      setOptions(null);
      setChecked(new Set(checkedIds));
    }
  }

  useEffect(() => {
    if (!popover.isOpen) return;
    searchRef.current?.focus({ preventScroll: true });
  }, [popover.isOpen]);

  useEffect(() => {
    if (!popover.isOpen) return;

    let current = true;
    const timer = setTimeout(
      () =>
        searchFn
          .current(query)
          .then(results => {
            if (!current) return;
            setOptions(results);
            setFailed(false);
          })
          .catch(() => current && setFailed(true)),
      query ? 200 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [popover.isOpen, query]);

  const toggle = (id: string) =>
    setChecked(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const done = () => {
    const before = new Set(checkedIds);
    const add = [...checked].filter(id => !before.has(id));
    const remove = checkedIds.filter(id => !checked.has(id));
    popover.close();
    popover.anchorRef.current?.focus();
    if (add.length || remove.length) onDone(add, remove);
  };

  return (
    <>
      <AddRow
        {...popover.anchorProps}
        aria-disabled={busy || undefined}
        aria-expanded={popover.isOpen}
        aria-haspopup="dialog"
        type="button"
      >
        + {triggerLabel}
      </AddRow>
      <Surface {...popover.popoverProps} aria-label={title} role="dialog">
        <PopoverTitle>{title}</PopoverTitle>
        <Search
          ref={searchRef}
          aria-label={placeholder}
          onChange={event => setQuery(event.target.value)}
          placeholder={placeholder}
          type="search"
          value={query}
        />
        {newLabel && (
          <NewRow title="Coming soon" type="button">
            + {newLabel}
          </NewRow>
        )}
        <Options aria-busy={options === null}>
          {failed ? (
            <Note role="alert">Couldn&apos;t load results. Try again.</Note>
          ) : options === null ? (
            <Note>Loading…</Note>
          ) : options.length ? (
            options.map(option => (
              <li key={option.id}>
                <label>
                  <input
                    checked={checked.has(option.id)}
                    onChange={() => toggle(option.id)}
                    type="checkbox"
                  />
                  <span>
                    {option.title}
                    {option.meta && <small>{option.meta}</small>}
                  </span>
                </label>
              </li>
            ))
          ) : (
            <Note>No matches.</Note>
          )}
        </Options>
        <Footer>
          <AtlasTextButton onClick={() => popover.close()} type="button">
            Cancel
          </AtlasTextButton>
          <DoneButton onClick={done} type="button">
            Done
          </DoneButton>
        </Footer>
      </Surface>
    </>
  );
}

const Surface = styled.div`
  ${popoverSurface}
  width: min(300px, calc(100vw - 16px));
  padding: 12px 8px 10px;
  border-color: ${COLORS.rdBorder};
  border-radius: 10px;
  box-shadow:
    0 1px 1.5px rgba(0, 0, 0, 0.04),
    0 8px 12px rgba(0, 0, 0, 0.08);
  color: ${COLORS.rdTextInk};

  &:popover-open {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
`;

const PopoverTitle = styled.p`
  padding: 0 8px 6px;
  font-size: 13.5px;
  font-weight: 600;
`;

const Search = styled.input`
  ${atlasFieldBox}
  margin: 0 4px 6px;
  padding: 7px 12px;
  border-color: transparent;
  border-radius: 999px;
  background: ${COLORS.rdTintNeutral};
  font-size: 13px;
`;

const NewRow = styled.button`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 8px;
  border: 0;
  border-radius: 10px;
  background: none;
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 13.5px;
  text-align: left;
  cursor: default;
`;

// A fixed height, so the popover is measured at full size when it opens and
// flips above the trigger when there's no room below.
const Options = styled.ul`
  height: 220px;
  margin: 4px 0 0;
  padding-top: 4px;
  overflow-y: auto;
  border-top: 1px solid #f0f0f2;
  list-style: none;

  label {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 8px;
    border-radius: 10px;
    font-size: 13.5px;
    cursor: pointer;
  }

  label:hover {
    background: ${COLORS.rdTintNeutral};
  }

  input {
    flex-shrink: 0;
    order: 1;
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: ${COLORS.rdAccent};
  }

  span {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  small {
    color: ${COLORS.rdTextSubtle};
    font-size: 12px;
  }
`;

const Note = styled.li`
  padding: 10px 8px;
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
`;

const Footer = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 8px 4px 0 8px;
`;

// && wins over the base rules, which can load after it.
const DoneButton = styled(AtlasTextButton)`
  && {
    padding: 4px 6px;
    color: ${COLORS.rdAccent};
    font-weight: 600;
  }
`;
