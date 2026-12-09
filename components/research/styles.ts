import Link from "next/link";
import styled, { css } from "styled-components";
import { Card } from "@/components/AppShell";
import COLORS from "@/styles/colors";

// Shared by the pattern and incident pages (Figma 4.1, 4.2).

export const Page = styled(Card)`
  padding: 36px 60px 48px;
  border-top-left-radius: 0;
  border-top-right-radius: 0;
  color: ${COLORS.rdTextInk};

  @media (max-width: 760px) {
    padding: 24px 16px 32px;
  }
`;

export const Breadcrumb = styled.nav`
  display: flex;
  gap: 8px;
  padding-bottom: 16px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13.5px;
  font-weight: 500;

  a {
    color: inherit;
    text-decoration: none;
  }

  a:hover {
    color: ${COLORS.rdTextInk};
  }

  span[aria-hidden] {
    color: ${COLORS.rdBorderStrong};
    font-weight: 400;
  }
`;

export const TitleRow = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 16px;
`;

export const TitleBlock = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
`;

export const Title = styled.h1`
  color: ${COLORS.rdTextInk};
  font-size: 30px;
  font-weight: 500;
  line-height: normal;
  letter-spacing: -0.3px;
  overflow-wrap: anywhere;
`;

export const ArchivedTag = styled.span`
  padding: 2px 7px;
  border-radius: 4px;
  background: ${COLORS.rdTagNeutralTint};
  color: ${COLORS.rdTagNeutralText};
  font-size: 13px;
`;

export const Meta = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
`;

export const HeaderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

export const unavailableAction = css`
  &[aria-disabled="true"] {
    color: ${COLORS.rdTextDisabled};
    cursor: not-allowed;

    svg {
      stroke: currentColor;
    }

    &:hover {
      background: none;
    }
  }
`;

export const HeaderButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }

  ${unavailableAction}

  /* Icon only on phones, so the title keeps its width. */
  @media (max-width: 600px) {
    span {
      display: none;
    }
  }
`;

// && wins over the base rules, which can load after it.
export const EditButton = styled(HeaderButton)<{ $active: boolean }>`
  && {
    padding: 4px 10px;
    background: ${({ $active }) => ($active ? COLORS.rdBorder : "none")};
  }
`;

export const Space = styled.div<{ $height: number }>`
  flex-shrink: 0;
  height: ${({ $height }) => $height}px;
`;

export const Facts = styled.dl`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 16px;

  > div {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  > div > dt {
    color: ${COLORS.rdTextSubtle};
    font-size: 12.5px;
  }

  > div > dd {
    color: ${COLORS.rdTextInk};
    font-size: 15px;
    font-weight: 500;
  }
`;

export const SectionHeading = styled.h2`
  display: flex;
  flex: 1;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  color: ${COLORS.rdTextInk};
  font-size: 16px;
  font-weight: 500;

  span {
    color: ${COLORS.rdTextFaint};
    font-size: 14px;
    font-weight: 400;
  }
`;

export const ColumnLabels = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 16px;
  padding: 4px 8px 10px;
  border-bottom: 1px solid ${COLORS.rdRowDivider};
  color: ${COLORS.rdTextFaint};
  font-size: 12.5px;
`;

export const AddRow = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  padding: 12px 8px;
  border: 0;
  background: none;
  color: ${COLORS.rdActionText};
  font: inherit;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    border-radius: 6px;
  }
`;

export const SourcePill = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px 4px 5px;
  border-radius: 999px;
  background: ${COLORS.rdTintNeutral};
  color: ${COLORS.rdTextBody};
  font-size: 12.5px;
  white-space: nowrap;
`;

export const QuietLink = styled(Link)`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: ${COLORS.rdTextQuiet};
  font-size: 12.5px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;

  &:hover {
    color: ${COLORS.rdTextInk};
  }
`;

export const ErrorText = styled.p`
  color: ${COLORS.atlasDangerText};
  font-size: 13px;
`;
