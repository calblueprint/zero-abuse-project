import styled from "styled-components";
import { TabButton, TabRow } from "@/components/Tabs";
import COLORS from "@/styles/colors";

export default function LibraryStatusTabs<Status extends string>({
  statuses,
  status,
  counts,
  onChange,
  label,
  labels,
  variant = "default",
}: {
  statuses: readonly Status[];
  status: Status;
  counts: Partial<Record<Status, number>>;
  onChange: (status: Status) => void;
  label: string;
  labels?: Partial<Record<Status, string>>;
  variant?: "default" | "neutral";
}) {
  const neutral = variant === "neutral";

  return (
    <StatusTabs as="nav" aria-label={label} $neutral={neutral}>
      {statuses.map(value => (
        <StatusTab
          key={value}
          $selected={status === value}
          $neutral={neutral}
          aria-pressed={status === value}
          type="button"
          onClick={() => onChange(value)}
        >
          {labels?.[value] ?? value}
          {(neutral || value !== "Archived") && counts[value] !== undefined && (
            <StatusCount $tone={value} $neutral={neutral}>
              {counts[value]}
            </StatusCount>
          )}
        </StatusTab>
      ))}
    </StatusTabs>
  );
}

const StatusTabs = styled(TabRow)<{ $neutral: boolean }>`
  border-bottom-color: ${p => (p.$neutral ? COLORS.rdBorder : COLORS.borderDefault)};
  scrollbar-width: ${p => (p.$neutral ? "auto" : "none")};
  &::-webkit-scrollbar {
    display: ${p => (p.$neutral ? "initial" : "none")};
  }
`;

const StatusTab = styled(TabButton)<{ $neutral: boolean }>`
  border-bottom-width: 2px;
  border-bottom-style: solid;
  border-bottom-color: ${p => {
    if (!p.$selected) return "transparent";
    return p.$neutral ? COLORS.rdAccent : COLORS.actionNavy;
  }};
  ${p =>
    p.$neutral &&
    `
      color: ${p.$selected ? COLORS.rdTextInk : COLORS.rdTextSecondary};

      &:hover {
        color: ${COLORS.rdAccent};
      }
    `}
`;

const StatusCount = styled.span<{ $tone: string; $neutral: boolean }>`
  border-radius: 999px;
  padding: 1px 8px;
  font-size: 13px;
  font-weight: 400;
  line-height: 18px;
  ${p => {
    if (p.$neutral)
      return p.$tone === "new"
        ? `background:${COLORS.rdAccentTint};color:${COLORS.rdAccent};`
        : `background:${COLORS.rdTintNeutral};color:${p.$tone === "all" ? COLORS.rdTextMuted : COLORS.rdTextBody};`;
    if (p.$tone === "Needs your review")
      return "background:#fbeda3;color:#5c4800;";
    if (p.$tone === "Saved") return "background:#f8d9cf;color:#8c3523;";
    if (p.$tone === "Confirmed" || p.$tone === "Verified")
      return "background:#d5ecdc;color:#1b6140;";
    return `background:#f3f6fa;color:${COLORS.mutedText};`;
  }}
`;
