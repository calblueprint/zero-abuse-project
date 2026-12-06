"use client";

import type {
  LibraryRow,
  LibraryView,
  TagTone,
} from "@/lib/research-library/rows";
import type { GroupColor, SavedGroup } from "@/lib/research-library/saved";
import type { LibraryActions } from "./useLibraryState";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import styled from "styled-components";
import ChevronDownIcon from "@/assets/icons/research-library/groups/chevron-down.svg";
import ChevronRightIcon from "@/assets/icons/research-library/groups/chevron-right.svg";
import MoreIcon from "@/assets/icons/research-library/more.svg";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import { GROUP_NAME_MAX, itemKey } from "@/lib/research-library/saved";
import COLORS from "@/styles/colors";
import { ColorPicker, GroupMark } from "./GroupMark";
import { rowRef } from "./useLibraryState";

const PREVIEW_COUNT = 2;
const NOT_IN_GROUP = "not-in-a-group";

/**
 * The Saved tab (Figma "saved, by group"): one card per group, then the saved
 * items that aren't in any group. An item shows in every group it's in.
 */
export default function SavedGroups({
  view,
  rows,
  groups,
  actions,
  emptyMessage,
}: {
  view: LibraryView;
  /** Saved rows of this view, already filtered, searched and sorted. */
  rows: LibraryRow[];
  groups: SavedGroup[];
  actions: LibraryActions;
  emptyMessage: string;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(groups.slice(0, 1).map(group => group.id)),
  );
  const [showAll, setShowAll] = useState<ReadonlySet<string>>(new Set());

  const rowsByKey = new Map(rows.map(row => [itemKey(rowRef(row)), row]));
  const grouped = new Set<string>();
  const sections = groups.map(group => {
    const groupRows = group.items.flatMap(item => {
      const row = rowsByKey.get(itemKey(item));
      if (row) grouped.add(itemKey(item));
      return row ? [row] : [];
    });
    return { group, rows: groupRows };
  });
  const ungrouped = rows.filter(row => !grouped.has(itemKey(rowRef(row))));

  if (!rows.length && !groups.length) {
    return <EmptyCard>{emptyMessage}</EmptyCard>;
  }

  const toggle = (
    id: string,
    set: ReadonlySet<string>,
    update: (next: Set<string>) => void,
  ) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    update(next);
  };

  const renderSection = (
    id: string,
    title: string,
    sectionRows: LibraryRow[],
    group?: SavedGroup,
  ) => {
    const open = expanded.has(id);
    const all = showAll.has(id);
    const visible = all ? sectionRows : sectionRows.slice(0, PREVIEW_COUNT);
    const hidden = sectionRows.length - visible.length;
    return (
      <Card key={id}>
        <CardHeader>
          <Toggle
            type="button"
            aria-expanded={open}
            aria-label={`${open ? "Collapse" : "Expand"} ${title}`}
            onClick={() => toggle(id, expanded, setExpanded)}
          >
            <Image
              src={open ? ChevronDownIcon : ChevronRightIcon}
              alt=""
              width={16}
              height={16}
            />
          </Toggle>
          {group ? (
            <GroupTitle
              group={group}
              actions={actions}
              count={sectionRows.length}
            />
          ) : (
            <>
              <CardName>{title}</CardName>
              <CardCount>{sectionRows.length}</CardCount>
            </>
          )}
        </CardHeader>
        {open &&
          (sectionRows.length ? (
            <>
              {visible.map(row => (
                <SavedRow key={row.id} row={row} view={view} />
              ))}
              {hidden > 0 && (
                <ShowMore
                  type="button"
                  onClick={() => toggle(id, showAll, setShowAll)}
                >
                  Show {hidden} more
                </ShowMore>
              )}
              {all && sectionRows.length > PREVIEW_COUNT && (
                <ShowMore
                  type="button"
                  onClick={() => toggle(id, showAll, setShowAll)}
                >
                  Show less
                </ShowMore>
              )}
            </>
          ) : (
            <CardEmpty>{`No saved ${view} in this group.`}</CardEmpty>
          ))}
      </Card>
    );
  };

  return (
    <Cards>
      {sections.map(({ group, rows: groupRows }) =>
        renderSection(group.id, group.name, groupRows, group),
      )}
      {ungrouped.length > 0 &&
        renderSection(NOT_IN_GROUP, "Not in a group", ungrouped)}
    </Cards>
  );
}

/** Mark, name (editable), count and the ··· menu of a group card. */
function GroupTitle({
  group,
  count,
  actions,
}: {
  group: SavedGroup;
  count: number;
  actions: LibraryActions;
}) {
  const menu = useAnchoredPopover({ align: "end" });
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(group.name);

  const commit = () => {
    const name = draft.trim();
    setRenaming(false);
    if (name && name !== group.name) actions.renameGroup(group.id, name);
    else setDraft(group.name);
  };

  return (
    <>
      <GroupMark
        name={renaming ? draft || group.name : group.name}
        color={group.color}
        size="large"
      />
      {renaming ? (
        <RenameInput
          autoFocus
          value={draft}
          maxLength={GROUP_NAME_MAX}
          aria-label="Group name"
          onChange={event => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={event => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") {
              setDraft(group.name);
              setRenaming(false);
            }
          }}
        />
      ) : (
        <CardName>{group.name}</CardName>
      )}
      <CardCount>{count}</CardCount>
      <Grow />
      {/* TODO: "Open group →" once there's a group page to open. */}
      <MenuButton
        {...menu.anchorProps}
        type="button"
        aria-label={`Options for ${group.name}`}
        $open={menu.isOpen}
      >
        ···
      </MenuButton>
      <Menu
        {...menu.popoverProps}
        role="menu"
        onKeyDown={event => {
          if (event.target instanceof HTMLInputElement) return;
          if (event.key.toLowerCase() === "r") {
            menu.close();
            setRenaming(true);
          }
          if (event.key === "Backspace" || event.key === "Delete") {
            menu.close();
            actions.deleteGroup(group.id);
          }
        }}
      >
        <MenuItem
          type="button"
          role="menuitem"
          onClick={() => {
            menu.close();
            setDraft(group.name);
            setRenaming(true);
          }}
        >
          Rename<Shortcut>R</Shortcut>
        </MenuItem>
        <MenuLabel>Color</MenuLabel>
        <MenuColors>
          <ColorPicker
            value={group.color}
            onChange={(color: GroupColor) =>
              actions.recolorGroup(group.id, color)
            }
          />
        </MenuColors>
        <MenuDivider />
        <MenuItem
          type="button"
          role="menuitem"
          $danger
          onClick={() => {
            menu.close();
            actions.deleteGroup(group.id);
          }}
        >
          Delete group<Shortcut>⌫</Shortcut>
        </MenuItem>
      </Menu>
    </>
  );
}

const TAG_STYLES: Record<TagTone, { background: string; color: string }> = {
  high: { background: COLORS.rdTagHighTint, color: COLORS.rdTagHighText },
  moderate: {
    background: COLORS.rdTagModerateTint,
    color: COLORS.rdTagModerateText,
  },
  neutral: {
    background: COLORS.rdTagNeutralTint,
    color: COLORS.rdTagNeutralText,
  },
};

function SavedRow({ row }: { row: LibraryRow; view: LibraryView }) {
  const meta =
    row.kind === "pattern"
      ? `${row.detail.primary}  ·  ${row.detail.secondary}`
      : `${row.detail.primary}  ·  ${row.date}`;
  return (
    <Row>
      <RowText>
        {row.href ? (
          <RowTitleLink href={row.href}>{row.title}</RowTitleLink>
        ) : (
          <RowTitle>{row.title}</RowTitle>
        )}
        <RowMeta>{meta}</RowMeta>
      </RowText>
      <TagCell>
        <Tag $tone={row.tag.tone}>{row.tag.label}</Tag>
      </TagCell>
      <DateCell>{row.date}</DateCell>
      {/* TODO: Row actions menu (no design yet). */}
      <MoreButton
        type="button"
        aria-label={`More actions for ${row.title}`}
        disabled
      >
        <Image src={MoreIcon} alt="" width={20} height={20} />
      </MoreButton>
    </Row>
  );
}

const Cards = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const Card = styled.section`
  overflow: hidden;
  border: 1px solid ${COLORS.rdBorder};
  border-radius: 12px;
  background: ${COLORS.surface};
`;

const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 18px;
`;

const Toggle = styled.button`
  display: flex;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
`;

const CardName = styled.h3`
  margin: 0;
  overflow: hidden;
  color: ${COLORS.rdTextInk};
  font-size: 15px;
  font-weight: 500;
  line-height: normal;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const CardCount = styled.span`
  color: ${COLORS.rdTextFaint};
  font-size: 13px;
  line-height: normal;
`;

const Grow = styled.span`
  flex: 1;
`;

const RenameInput = styled.input`
  min-width: 200px;
  padding: 2px 6px;
  border: 1.5px solid ${COLORS.rdActionText};
  border-radius: 6px;
  outline: none;
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 15px;
  font-weight: 500;
`;

const MenuButton = styled.button<{ $open: boolean }>`
  padding: 0 2px 0 6px;
  border: none;
  border-radius: 6px;
  background: ${({ $open }) => ($open ? COLORS.rdTintNeutral : "transparent")};
  color: ${COLORS.rdTextFaint};
  font: inherit;
  font-size: 16px;
  font-weight: 500;
  line-height: normal;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }
`;

const Menu = styled.div`
  position: fixed;
  inset: auto;
  width: 232px;
  margin: 0;
  padding: 6px;
  border: 1px solid ${COLORS.rdBorder};
  border-radius: 10px;
  background: ${COLORS.surface};
  filter: drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.04))
    drop-shadow(0 8px 12px rgba(0, 0, 0, 0.08));

  &:popover-open {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
`;

const MenuItem = styled.button<{ $danger?: boolean }>`
  display: flex;
  justify-content: space-between;
  padding: 7px 10px;
  border: none;
  border-radius: 6px;
  background: none;
  color: ${({ $danger }) => ($danger ? COLORS.rdDanger : COLORS.rdTextInk)};
  font: inherit;
  font-size: 13.5px;
  line-height: normal;
  text-align: left;
  cursor: pointer;

  &:hover,
  &:focus-visible {
    background: ${COLORS.rdTintNeutral};
    outline: none;
  }
`;

const Shortcut = styled.span`
  color: ${COLORS.rdTextFaint};
  font-size: 12px;
`;

const MenuLabel = styled.p`
  margin: 0;
  padding: 8px 0 4px 10px;
  color: ${COLORS.rdTextSubtle};
  font-size: 12px;
  line-height: normal;
`;

const MenuColors = styled.div`
  padding: 0 10px 8px;
`;

const MenuDivider = styled.hr`
  height: 1px;
  margin: 0;
  border: none;
  background: ${COLORS.rdRowDivider};
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 10px 18px 10px 70px;
  border-bottom: 1px solid ${COLORS.rdRowDivider};
`;

const RowText = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

const rowText = `
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: normal;
`;

const RowTitle = styled.span`
  ${rowText}
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
`;

const RowTitleLink = styled(Link)`
  ${rowText}
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const RowMeta = styled.span`
  ${rowText}
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  white-space: pre;
`;

const TagCell = styled.div`
  display: flex;
  flex: none;
  width: 96px;

  @media (max-width: 900px) {
    display: none;
  }
`;

const Tag = styled.span<{ $tone: TagTone }>`
  padding: 2px 7px;
  border-radius: 4px;
  background: ${({ $tone }) => TAG_STYLES[$tone].background};
  color: ${({ $tone }) => TAG_STYLES[$tone].color};
  font-size: 13px;
  line-height: normal;
  white-space: nowrap;
`;

const DateCell = styled.span`
  flex: none;
  width: 84px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
  line-height: normal;
  white-space: nowrap;
`;

const MoreButton = styled.button`
  display: flex;
  flex: none;
  padding: 0;
  border: none;
  background: none;

  &:disabled {
    cursor: default;
  }
`;

const ShowMore = styled.button`
  display: block;
  width: 100%;
  padding: 12px 0 12px 70px;
  border: none;
  border-top: 1px solid ${COLORS.rdCardDivider};
  background: none;
  color: ${COLORS.rdAccent};
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: normal;
  text-align: left;
  cursor: pointer;
`;

const CardEmpty = styled.p`
  margin: 0;
  padding: 4px 18px 16px 70px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
`;

const EmptyCard = styled.p`
  margin: 0;
  padding: 48px 24px;
  border: 1px solid ${COLORS.rdEmptyBorder};
  border-radius: 16px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13.5px;
  text-align: center;
`;
