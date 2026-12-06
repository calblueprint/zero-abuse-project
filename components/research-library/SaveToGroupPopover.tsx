"use client";

import type {
  GroupColor,
  ItemRef,
  SavedGroup,
} from "@/lib/research-library/saved";
import type { LibraryActions } from "./useLibraryState";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import RadioSelectedIcon from "@/assets/icons/research-library/filters/radio-selected.svg";
import CheckCircleIcon from "@/assets/icons/research-library/groups/check-circle.svg";
import NewGroupIcon from "@/assets/icons/research-library/groups/new-group.svg";
import {
  GROUP_NAME_MAX,
  groupsContainingAll,
  nextGroupColor,
} from "@/lib/research-library/saved";
import COLORS from "@/styles/colors";
import { ColorPicker, GroupMark } from "./GroupMark";

export type SaveTarget = {
  anchor: HTMLElement;
  items: ItemRef[];
  /** Opened from a bookmark that was already filled: offer to unsave. */
  canUnsave: boolean;
};

const OFFSET = 6;
const MARGIN = 12;

/**
 * "Saved · add to a group" (Figma 3.3). Bookmarking saves straight away and
 * opens this; picking groups is optional. One item can be in several groups.
 */
export default function SaveToGroupPopover({
  target,
  groups,
  actions,
  onClose,
}: {
  target: SaveTarget;
  groups: SavedGroup[];
  actions: LibraryActions;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const initial = useMemo(
    () => groupsContainingAll(groups, target.items),
    // Only when the popover opens for a target, not on every group change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [target],
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(initial);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<GroupColor>(() => nextGroupColor(groups));

  // Open as a native popover next to the anchor, flipping above if needed.
  useLayoutEffect(() => {
    const popover = ref.current;
    if (!popover) return;
    popover.showPopover();
    const rect = target.anchor.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = popover;
    const left = Math.min(
      Math.max(MARGIN, rect.left - 12),
      document.documentElement.clientWidth - width - MARGIN,
    );
    const below = rect.bottom + OFFSET;
    const top =
      below + height > window.innerHeight - MARGIN &&
      rect.top - OFFSET - height > MARGIN
        ? rect.top - OFFSET - height
        : below;
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  }, [target]);

  const close = () => ref.current?.hidePopover();

  const apply = () => {
    const add = [...selected].filter(id => !initial.has(id));
    const remove = [...initial].filter(id => !selected.has(id));
    close();
    if (add.length || remove.length) {
      actions.updateGroups(target.items, add, remove);
    }
  };

  const create = () => {
    const groupName = name.trim();
    if (!groupName) return;
    apply();
    actions.createGroup(groupName, color, target.items);
  };

  const search = query.trim().toLowerCase();
  const visibleGroups = search
    ? groups.filter(group => group.name.toLowerCase().includes(search))
    : groups;
  const multiple = target.items.length > 1;

  return (
    <Popover
      ref={ref}
      popover="auto"
      role="dialog"
      aria-label="Save to group"
      onToggle={event => {
        if (event.newState === "closed") onClose();
      }}
    >
      <Head>
        <strong>{multiple ? `${target.items.length} items` : "Saved"}</strong>
        <span>{"  ·  "}add to a group</span>
      </Head>
      <FindWrap>
        <Find
          type="search"
          value={query}
          placeholder="Find a group"
          aria-label="Find a group"
          onChange={event => setQuery(event.target.value)}
        />
      </FindWrap>

      {creating ? (
        <NewGroup>
          <NameField>
            <GroupMark name={name || "?"} color={color} />
            <NameInput
              autoFocus
              value={name}
              maxLength={GROUP_NAME_MAX}
              placeholder="Group name"
              aria-label="New group name"
              onChange={event => setName(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  create();
                }
              }}
            />
          </NameField>
          <ColorRow>
            <ColorLabel>Color</ColorLabel>
            <ColorPicker value={color} onChange={setColor} />
          </ColorRow>
        </NewGroup>
      ) : (
        <GroupButton type="button" onClick={() => setCreating(true)}>
          <Image src={NewGroupIcon} alt="" width={20} height={20} />
          <GroupName>New group</GroupName>
        </GroupButton>
      )}

      {groups.length > 0 && <Divider />}
      <GroupList>
        {visibleGroups.map(group => {
          const checked = selected.has(group.id);
          return (
            <GroupButton
              key={group.id}
              type="button"
              role="checkbox"
              aria-checked={checked}
              onClick={() => {
                const next = new Set(selected);
                if (checked) next.delete(group.id);
                else next.add(group.id);
                setSelected(next);
              }}
            >
              <GroupMark name={group.name} color={group.color} />
              <GroupName>{group.name}</GroupName>
              <GroupCount>{group.items.length}</GroupCount>
              <Image
                src={checked ? RadioSelectedIcon : CheckCircleIcon}
                alt=""
                width={16}
                height={16}
              />
            </GroupButton>
          );
        })}
        {search && visibleGroups.length === 0 && (
          <Empty>No groups match “{query.trim()}”.</Empty>
        )}
      </GroupList>

      <Footer>
        {target.canUnsave && (
          <Unsave
            type="button"
            onClick={() => {
              close();
              actions.setSaved(target.items, false);
            }}
          >
            Remove from saved
          </Unsave>
        )}
        <FooterButton type="button" onClick={close}>
          Cancel
        </FooterButton>
        {creating ? (
          <FooterButton
            type="button"
            $primary
            disabled={!name.trim()}
            onClick={create}
          >
            Create
          </FooterButton>
        ) : (
          <FooterButton type="button" $primary onClick={apply}>
            Done
          </FooterButton>
        )}
      </Footer>
    </Popover>
  );
}

const Popover = styled.div`
  position: fixed;
  inset: auto;
  width: 280px;
  max-height: min(480px, calc(100vh - 24px));
  margin: 0;
  padding: 12px 8px 10px;
  overflow-y: auto;
  border: 1px solid ${COLORS.rdBorder};
  border-radius: 10px;
  background: ${COLORS.surface};
  color: ${COLORS.rdTextInk};
  filter: drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.04))
    drop-shadow(0 8px 12px rgba(0, 0, 0, 0.08));

  &:popover-open {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
`;

const Head = styled.p`
  margin: 0;
  padding: 0 8px 6px;
  font-size: 13.5px;
  line-height: normal;
  white-space: pre;

  strong {
    font-weight: 600;
  }

  span {
    color: ${COLORS.rdTextSubtle};
  }
`;

const FindWrap = styled.div`
  padding: 0 4px 6px;
`;

const Find = styled.input`
  width: 100%;
  padding: 7px 12px;
  border: none;
  border-radius: 999px;
  outline: none;
  background: ${COLORS.rdTintNeutral};
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 13px;
  line-height: normal;

  &::placeholder {
    color: ${COLORS.rdTextSubtle};
  }
`;

const GroupList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const GroupButton = styled.button`
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 8px;
  border: none;
  border-radius: 10px;
  background: none;
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 13.5px;
  line-height: normal;
  text-align: left;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }
`;

const GroupName = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const GroupCount = styled.span`
  color: ${COLORS.rdTextFaint};
  font-size: 12.5px;
`;

const NewGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 2px 4px 4px;
`;

const NameField = styled.label`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px 6px 8px;
  border: 1.5px solid ${COLORS.rdActionText};
  border-radius: 8px;
  background: ${COLORS.surface};

  > span {
    width: 20px;
    height: 14px;
  }
`;

const NameInput = styled.input`
  flex: 1;
  min-width: 0;
  padding: 0;
  border: none;
  outline: none;
  background: none;
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 13.5px;
  line-height: normal;
  caret-color: ${COLORS.rdActionText};
`;

const ColorRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 4px 2px 6px;
`;

const ColorLabel = styled.span`
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
`;

const Divider = styled.hr`
  width: calc(100% - 16px);
  height: 1px;
  margin: 4px 8px;
  border: none;
  background: ${COLORS.rdPanelDivider};
`;

const Empty = styled.p`
  margin: 0;
  padding: 7px 8px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
`;

const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 8px 4px 0 8px;
`;

const FooterButton = styled.button<{ $primary?: boolean }>`
  padding: 4px 6px;
  border: none;
  border-radius: 8px;
  background: none;
  color: ${({ $primary }) => ($primary ? COLORS.rdAccent : COLORS.rdTextBody)};
  font: inherit;
  font-size: 12.5px;
  font-weight: ${({ $primary }) => ($primary ? 600 : 500)};
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

const Unsave = styled(FooterButton)`
  margin-right: auto;
  padding-left: 0;
  color: ${COLORS.rdTextSubtle};
`;
