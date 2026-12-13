"use client";

import type {
  LibraryRow,
  LibrarySection,
  LibrarySort,
  LibrarySortKey,
  TagTone,
} from "@/lib/library/rows";
import Link from "next/link";
import styled, { css } from "styled-components";
import SortHeader from "@/components/SortHeader";
import COLORS from "@/styles/colors";
import OpenSourceForm from "./OpenSourceForm";
import { BookmarkIcon } from "./styles";

const COLUMN_LABELS: Record<LibrarySection, [string, string, string]> = {
  patterns: ["Evidence", "Priority", "Emerged"],
  incidents: ["Lead source", "Sources", "Published"],
};

export default function LibraryTable({
  view,
  rows,
  emptyMessage,
  sort,
  onSort,
}: {
  view: LibrarySection;
  rows: LibraryRow[];
  emptyMessage: string;
  sort: LibrarySort;
  onSort: (column: LibrarySortKey) => void;
}) {
  const [detailLabel, tagLabel, dateLabel] = COLUMN_LABELS[view];
  const header = (column: LibrarySortKey, label: string) => (
    <SortHeader
      label={label}
      direction={sort.sort === column ? sort.dir : null}
      onSort={() => onSort(column)}
    />
  );

  if (rows.length === 0) return <Empty>{emptyMessage}</Empty>;

  return (
    <div>
      <ColumnLabels>
        <NameCell>{header("title", "Title")}</NameCell>
        <DetailCell>{header("detail", detailLabel)}</DetailCell>
        <TagCell>{header("tag", tagLabel)}</TagCell>
        <DateCell>{header("date", dateLabel)}</DateCell>
      </ColumnLabels>
      <List>
        {rows.map(row => (
          <Row key={row.id}>
            <NameCell>
              <TitleLine>
                <TitleLink href={row.href}>{row.title}</TitleLink>
                {row.saved && (
                  <span role="img" aria-label="Saved">
                    <BookmarkIcon filled />
                  </span>
                )}
              </TitleLine>
              <Meta>{row.meta}</Meta>
            </NameCell>
            <DetailCell>
              {row.kind === "incident" ? (
                <OpenSourceForm itemId={row.id}>
                  <SourceButton
                    type="submit"
                    aria-label={`View source: ${row.detail.secondary}`}
                  >
                    {row.detail.primary}
                  </SourceButton>
                </OpenSourceForm>
              ) : (
                <DetailPrimary>{row.detail.primary}</DetailPrimary>
              )}
              <DetailSecondary>{row.detail.secondary}</DetailSecondary>
            </DetailCell>
            <TagCell>
              <Tag $tone={row.tag.tone}>{row.tag.label}</Tag>
            </TagCell>
            <DateCell>
              <DateText>{row.date}</DateText>
            </DateCell>
          </Row>
        ))}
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

const Row = styled.div`
  ${rowLayout}
  padding-top: 12px;
  padding-bottom: 12px;
`;

const List = styled.div`
  display: flex;
  flex-direction: column;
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

const TitleLink = styled(Link)`
  ${titleText}
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const TitleLine = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;

  > span {
    flex: none;
    display: inline-flex;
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

const SourceButton = styled(DetailPrimary).attrs({ as: "button" })`
  max-width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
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
  low: { background: COLORS.tagBlueTint, color: COLORS.tagBlueText },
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
  white-space: nowrap;
  ${hideWhenNarrow}
`;

const DateText = styled.span`
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
  line-height: normal;
`;

const Empty = styled.p`
  margin: 0;
  padding: 32px 8px;
  border-bottom: 1px solid ${COLORS.rdRowDivider};
  color: ${COLORS.rdTextSubtle};
  font-size: 14px;
`;
