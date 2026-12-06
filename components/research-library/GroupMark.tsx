"use client";

import type { GroupColor } from "@/lib/research-library/saved";
import styled from "styled-components";
import BlueDot from "@/assets/icons/research-library/groups/color-blue.svg";
import BrownDot from "@/assets/icons/research-library/groups/color-brown.svg";
import GrayDot from "@/assets/icons/research-library/groups/color-gray.svg";
import GreenDot from "@/assets/icons/research-library/groups/color-green.svg";
import OrangeDot from "@/assets/icons/research-library/groups/color-orange.svg";
import PinkDot from "@/assets/icons/research-library/groups/color-pink.svg";
import PurpleDot from "@/assets/icons/research-library/groups/color-purple.svg";
import RedDot from "@/assets/icons/research-library/groups/color-red.svg";
import YellowDot from "@/assets/icons/research-library/groups/color-yellow.svg";
import { groupInitial, savedGroupColors } from "@/lib/research-library/saved";

const DOTS: Record<GroupColor, { src: string }> = {
  gray: GrayDot,
  brown: BrownDot,
  orange: OrangeDot,
  yellow: YellowDot,
  green: GreenDot,
  blue: BlueDot,
  purple: PurpleDot,
  pink: PinkDot,
  red: RedDot,
};

/** Notion's palette, as used for group marks and color dots in Figma 3.3. */
export const GROUP_COLOR_STYLES: Record<
  GroupColor,
  { dot: string; tint: string; text: string; label: string }
> = {
  gray: { dot: "#9B9A97", tint: "#E3E2E0", text: "#32302C", label: "Gray" },
  brown: { dot: "#9F6B53", tint: "#EEE0DA", text: "#442A1E", label: "Brown" },
  orange: { dot: "#D9730D", tint: "#FADEC9", text: "#49290E", label: "Orange" },
  yellow: { dot: "#CB912F", tint: "#FDECC8", text: "#402C1B", label: "Yellow" },
  green: { dot: "#448361", tint: "#DBEDDB", text: "#1C3829", label: "Green" },
  blue: { dot: "#337EA9", tint: "#D3E5EF", text: "#183347", label: "Blue" },
  purple: { dot: "#9065B0", tint: "#E8DEEE", text: "#412454", label: "Purple" },
  pink: { dot: "#C14C8A", tint: "#F5E0E9", text: "#4C2337", label: "Pink" },
  red: { dot: "#D44C47", tint: "#FFE2DD", text: "#5D1715", label: "Red" },
};

/** The colored square with the group's first letter. */
export function GroupMark({
  name,
  color,
  size = "small",
}: {
  name: string;
  color: GroupColor;
  size?: "small" | "large";
}) {
  return (
    <Mark aria-hidden $color={color} $large={size === "large"}>
      {groupInitial(name)}
    </Mark>
  );
}

/** A row of the nine color dots; the chosen one gets a ring. */
export function ColorPicker({
  value,
  onChange,
  label = "Color",
}: {
  value: GroupColor;
  onChange: (color: GroupColor) => void;
  label?: string;
}) {
  return (
    <Dots role="radiogroup" aria-label={label}>
      {savedGroupColors.map(color => (
        <Dot
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={GROUP_COLOR_STYLES[color].label}
          $color={color}
          $selected={value === color}
          onClick={() => onChange(color)}
        />
      ))}
    </Dots>
  );
}

const Mark = styled.span<{ $color: GroupColor; $large: boolean }>`
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  background: ${({ $color }) => GROUP_COLOR_STYLES[$color].tint};
  color: ${({ $color }) => GROUP_COLOR_STYLES[$color].text};
  font-size: ${({ $large }) => ($large ? "11.5px" : "11px")};
  font-weight: 500;
  line-height: normal;
`;

const Dots = styled.div`
  display: flex;
  gap: 3px;
`;

// Figma: a 12px dot (the color's SVG); the chosen one sits in a 1.5px ring.
const Dot = styled.button<{ $color: GroupColor; $selected: boolean }>`
  width: 20px;
  height: 20px;
  padding: 0;
  border: 1.5px solid
    ${({ $color, $selected }) =>
      $selected ? GROUP_COLOR_STYLES[$color].dot : "transparent"};
  border-radius: 999px;
  background: url(${({ $color }) => DOTS[$color].src}) center / 20px 20px
    no-repeat;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid ${({ $color }) => GROUP_COLOR_STYLES[$color].dot};
    outline-offset: 1px;
  }
`;
