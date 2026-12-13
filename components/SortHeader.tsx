import type { SortDirection } from "@/lib/validation/search-params";
import styled from "styled-components";
import COLORS from "@/styles/colors";
import AtlasIcon from "./AtlasIcon";

/** A column name that sorts its list: click to sort, click again to reverse. */
export default function SortHeader({
  label,
  direction,
  onSort,
}: {
  label: string;
  /** This column's order, or null while another column sorts the list. */
  direction: SortDirection | null;
  onSort: () => void;
}) {
  return (
    <SortButton
      type="button"
      $active={direction !== null}
      title={
        direction
          ? `Sorted ${direction === "asc" ? "ascending" : "descending"}. Click to reverse.`
          : `Sort by ${label}`
      }
      onClick={onSort}
    >
      {label}
      {direction ? (
        <AtlasIcon
          name="chevron"
          direction={direction === "asc" ? "up" : "down"}
          size={14}
          color="currentColor"
        />
      ) : (
        <AtlasIcon name="sort" />
      )}
    </SortButton>
  );
}

const SortButton = styled.button<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: none;
  color: ${({ $active }) => ($active ? COLORS.rdTextBody : "inherit")};
  font: inherit;
  white-space: nowrap;
  cursor: pointer;

  [data-atlas-icon="sort"] {
    color: ${COLORS.rdTextDisabled};
  }

  &:hover {
    color: ${COLORS.rdTextBody};

    [data-atlas-icon="sort"] {
      color: inherit;
    }
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;
