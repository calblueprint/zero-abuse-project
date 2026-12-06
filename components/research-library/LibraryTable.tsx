"use client";

import type {
  LibraryRow,
  LibraryView,
  TagTone,
} from "@/lib/research-library/rows";
import Image from "next/image";
import Link from "next/link";
import styled, { css } from "styled-components";
import BookmarkSavedIcon from "@/assets/icons/research-library/bookmark-saved.svg";
import BookmarkIcon from "@/assets/icons/research-library/bookmark.svg";
import CheckboxCheckedIcon from "@/assets/icons/research-library/checkbox-checked.svg";
import MoreIcon from "@/assets/icons/research-library/more.svg";
import COLORS from "@/styles/colors";

const COLUMN_LABELS: Record<LibraryView, [string, string, string]> = {
  patterns: ["Evidence", "Priority", "Last updated"],
  incidents: ["Lead source", "Sources", "Date of incident"],
};

type LibraryTableProps = {
  view: LibraryView;
  rows: LibraryRow[];
  selected: ReadonlySet<string>;
  onSelectedChange: (selected: ReadonlySet<string>) => void;
  /** Bookmark click: saves the row and opens "Save to group" at `anchor`. */
  onBookmark: (row: LibraryRow, anchor: HTMLElement) => void;
  onSaveToGroup: (ids: string[], anchor: HTMLElement) => void;
  onMarkRead: (ids: string[]) => void;
  onArchive: (ids: string[]) => void;
  emptyMessage: string;
};

export default function LibraryTable({
  view,
  rows,
  selected,
  onSelectedChange,
  onBookmark,
  onSaveToGroup,
  onMarkRead,
  onArchive,
  emptyMessage,
}: LibraryTableProps) {
  const [detailLabel, tagLabel, dateLabel] = COLUMN_LABELS[view];
  const allSelected = rows.length > 0 && rows.every(r => selected.has(r.id));

  const toggleRow = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectedChange(next);
  };
  const clear = () => onSelectedChange(new Set());
  const runBulk = (action: (ids: string[]) => void) => {
    action([...selected]);
    clear();
  };

  if (rows.length === 0) {
    return <Empty>{emptyMessage}</Empty>;
  }

  return (
    <div>
      {selected.size > 0 ? (
        // Selecting rows swaps the column labels for bulk actions.
        <SelectionBar aria-label="Bulk actions">
          <Checkbox
            type="checkbox"
            aria-label={allSelected ? "Clear selection" : "Select all on page"}
            checked={allSelected}
            ref={input => {
              if (input) input.indeterminate = !allSelected;
            }}
            onChange={() =>
              onSelectedChange(
                allSelected ? new Set() : new Set(rows.map(r => r.id)),
              )
            }
          />
          <BookmarkSpace />
          <SelectedCount>{selected.size} selected</SelectedCount>
          <Separator />
          <BulkAction
            type="button"
            onClick={event => onSaveToGroup([...selected], event.currentTarget)}
          >
            Save to group
          </BulkAction>
          <BulkAction type="button" onClick={() => runBulk(onMarkRead)}>
            Mark as read
          </BulkAction>
          <BulkAction type="button" onClick={() => runBulk(onArchive)}>
            Archive
          </BulkAction>
          <Grow />
          <BulkAction type="button" $quiet onClick={clear}>
            Clear selection
          </BulkAction>
        </SelectionBar>
      ) : (
        <ColumnLabels aria-hidden>
          <SelectSpace />
          <NameCell />
          <DetailCell>{detailLabel}</DetailCell>
          <TagCell>{tagLabel}</TagCell>
          <DateCell>{dateLabel}</DateCell>
          <MoreSpace />
        </ColumnLabels>
      )}

      <List>
        {rows.map(row => {
          const isSelected = selected.has(row.id);
          return (
            <Row key={row.id} $selected={isSelected}>
              <SelectCell>
                <Checkbox
                  type="checkbox"
                  aria-label={`Select ${row.title}`}
                  checked={isSelected}
                  onChange={() => toggleRow(row.id)}
                />
                <IconButton
                  type="button"
                  aria-label={
                    row.saved ? `Saved: ${row.title}` : `Save ${row.title}`
                  }
                  aria-pressed={row.saved}
                  aria-haspopup="dialog"
                  onClick={event => onBookmark(row, event.currentTarget)}
                >
                  <Image
                    src={row.saved ? BookmarkSavedIcon : BookmarkIcon}
                    alt=""
                    width={16}
                    height={16}
                  />
                </IconButton>
              </SelectCell>
              <NameCell>
                {row.href ? (
                  <TitleLink href={row.href}>{row.title}</TitleLink>
                ) : (
                  <Title>{row.title}</Title>
                )}
                <Meta>{row.meta}</Meta>
              </NameCell>
              <DetailCell>
                <DetailPrimary>{row.detail.primary}</DetailPrimary>
                <DetailSecondary>{row.detail.secondary}</DetailSecondary>
              </DetailCell>
              <TagCell>
                <Tag $tone={row.tag.tone}>{row.tag.label}</Tag>
              </TagCell>
              <DateCell>{row.date}</DateCell>
              {/* TODO: Row actions menu (no design yet). */}
              <IconButton
                type="button"
                aria-label={`More actions for ${row.title}`}
                disabled
              >
                <Image src={MoreIcon} alt="" width={20} height={20} />
              </IconButton>
            </Row>
          );
        })}
      </List>
    </div>
  );
}

const rowLayout = css`
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 8px;
  border-bottom: 1px solid ${COLORS.rdRowDivider};
`;

const ColumnLabels = styled.div`
  ${rowLayout}
  padding-bottom: 10px;
  color: ${COLORS.rdTextFaint};
  font-size: 12.5px;
  line-height: normal;
`;

const SelectionBar = styled.div`
  ${rowLayout}
  height: 48px;
  font-size: 13.5px;
  line-height: normal;
`;

const Row = styled.div<{ $selected: boolean }>`
  ${rowLayout}
  padding-top: 12px;
  padding-bottom: 12px;
  background: ${({ $selected }) =>
    $selected ? COLORS.rdRowSelected : "transparent"};
`;

const List = styled.div`
  display: flex;
  flex-direction: column;
`;

const SelectSpace = styled.div`
  flex: none;
  width: 44px;
`;

const SelectCell = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
`;

const Checkbox = styled.input`
  flex: none;
  width: 16px;
  height: 16px;
  margin: 0;
  border: 1.25px solid ${COLORS.rdCheckboxBorder};
  border-radius: 4px;
  background: ${COLORS.surface};
  appearance: none;
  cursor: pointer;

  &:checked {
    border: none;
    background: url(${CheckboxCheckedIcon.src}) center / 16px 16px no-repeat;
  }

  /* "Some selected": accent box with a white dash. */
  &:indeterminate {
    border: none;
    background:
      linear-gradient(${COLORS.surface}, ${COLORS.surface}) center / 8px 1.75px
        no-repeat,
      ${COLORS.rdAccent};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const BookmarkSpace = styled.div`
  flex: none;
  width: 12px;
`;

const IconButton = styled.button`
  display: flex;
  flex: none;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;

  &:disabled {
    cursor: default;
  }
`;

const MoreSpace = styled.div`
  flex: none;
  width: 20px;
`;

const NameCell = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
`;

const ellipsis = css`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const titleText = css`
  ${ellipsis}
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  line-height: normal;
`;

const Title = styled.span`
  ${titleText}
`;

const TitleLink = styled(Link)`
  ${titleText}
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const Meta = styled.span`
  ${ellipsis}
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  line-height: normal;
`;

const hideWhenNarrow = css`
  @media (max-width: 900px) {
    display: none;
  }
`;

const DetailCell = styled.div`
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 1px;
  width: 230px;
  ${hideWhenNarrow}
`;

const DetailPrimary = styled.span`
  ${ellipsis}
  color: ${COLORS.rdTextBody};
  font-size: 13.5px;
  line-height: normal;
`;

const DetailSecondary = styled.span`
  ${ellipsis}
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  line-height: normal;
`;

const TagCell = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  width: 110px;
  min-height: 20px;
`;

const tagTones: Record<TagTone, { background: string; color: string }> = {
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

const Tag = styled.span<{ $tone: TagTone }>`
  padding: 2px 7px;
  border-radius: 4px;
  background: ${({ $tone }) => tagTones[$tone].background};
  color: ${({ $tone }) => tagTones[$tone].color};
  font-size: 13px;
  line-height: normal;
  white-space: nowrap;
`;

const DateCell = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  width: 120px;
  min-height: 20px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
  line-height: normal;
  white-space: nowrap;
  ${hideWhenNarrow}
`;

const SelectedCount = styled.span`
  flex: none;
  font-weight: 600;
`;

const Separator = styled.span`
  flex: none;
  width: 1px;
  height: 16px;
  background: ${COLORS.rdBorder};
`;

const BulkAction = styled.button<{ $quiet?: boolean }>`
  flex: none;
  padding: 0;
  border: none;
  background: none;
  color: ${({ $quiet }) => ($quiet ? COLORS.rdTextSubtle : COLORS.rdTextBody)};
  font: inherit;
  font-weight: 500;
  cursor: pointer;

  &:disabled {
    cursor: not-allowed;
  }
`;

const Grow = styled.div`
  flex: 1;
`;

const Empty = styled.p`
  margin: 0;
  padding: 32px 8px;
  border-bottom: 1px solid ${COLORS.rdRowDivider};
  color: ${COLORS.rdTextSubtle};
  font-size: 14px;
`;
