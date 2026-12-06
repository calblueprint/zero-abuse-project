import type { PersonRecord } from "./view";
import styled from "styled-components";
import { getInitials } from "@/lib/utils";
import COLORS from "@/styles/colors";
import { avatarTint } from "./view";

// Figma's initials size for each avatar size.
const FONT_SIZES = { 24: 9.5, 32: 11.5, 44: 15 } as const;

type PersonAvatarProps = {
  person: PersonRecord;
  size: keyof typeof FONT_SIZES;
  // Overlapping avatars get a ring in the background color.
  ring?: string;
};

export default function PersonAvatar({
  person,
  size,
  ring,
}: PersonAvatarProps) {
  const initials =
    getInitials(person.firstName, person.lastName) ||
    (person.email?.[0] ?? "?").toUpperCase();

  return (
    <Circle
      aria-hidden="true"
      $ring={ring}
      $size={size}
      $tint={avatarTint(person.userId)}
    >
      {initials}
    </Circle>
  );
}

const Circle = styled.span<{
  $size: keyof typeof FONT_SIZES;
  $tint: string;
  $ring?: string;
}>`
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  border: ${({ $ring }) => ($ring ? `2px solid ${$ring}` : "0")};
  border-radius: 999px;
  background: ${({ $tint }) => $tint};
  color: ${COLORS.atlasInkSoft};
  font-size: ${({ $size }) => FONT_SIZES[$size]}px;
  font-weight: 600;
  line-height: 1;
`;
