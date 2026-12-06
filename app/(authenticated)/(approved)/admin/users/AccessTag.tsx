import type { AccessStatus } from "./view";
import styled from "styled-components";
import COLORS from "@/styles/colors";
import { Tag } from "@/styles/controls";
import { ACCESS_LABELS } from "./view";

const TONES: Record<AccessStatus, { tint: string; text: string }> = {
  admin: { tint: COLORS.tagBlueTint, text: COLORS.tagBlueText },
  member: { tint: COLORS.tagGrayTint, text: COLORS.tagGrayText },
  pending: { tint: COLORS.tagYellowTint, text: COLORS.tagYellowText },
  invited: { tint: COLORS.tagGreenTint, text: COLORS.tagGreenText },
  revoked: { tint: COLORS.tagRedTint, text: COLORS.tagRedText },
};

export default function AccessTag({ status }: { status: AccessStatus }) {
  const tone = TONES[status];

  return (
    <NotionTag $text={tone.text} $tint={tone.tint}>
      {ACCESS_LABELS[status]}
    </NotionTag>
  );
}

// Notion-style: smaller radius and regular weight.
const NotionTag = styled(Tag)`
  height: auto;
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 13px;
  font-weight: 400;
  line-height: normal;
`;
