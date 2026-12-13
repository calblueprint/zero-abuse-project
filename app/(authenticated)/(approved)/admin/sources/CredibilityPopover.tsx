"use client";

import type { ReactNode } from "react";
import styled from "styled-components";
import InfoIcon from "@/assets/icons/info.svg";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import COLORS from "@/styles/colors";
import { popoverSurface } from "@/styles/popover";
import { CREDIBILITY_LABELS, SOURCE_TIERS } from "./validation";

const explanations = {
  "1": "Agencies, courts, law enforcement",
  "2": "News and research",
  "3": "Everything else",
};

export default function CredibilityPopover({
  triggerLabel,
  heading = "Credibility",
}: {
  triggerLabel?: string;
  /** Shown before the info button, such as the column's sort control. */
  heading?: ReactNode;
} = {}) {
  const popover = useAnchoredPopover({ offset: 10 });
  const titleId = `${popover.id}-title`;

  return (
    <>
      <Heading>
        {!triggerLabel && heading}
        <InfoButton
          {...popover.anchorProps}
          $text={Boolean(triggerLabel)}
          type="button"
          aria-label="How credibility works"
          aria-expanded={popover.isOpen}
          aria-controls={popover.id}
        >
          {triggerLabel ? triggerLabel : <InfoMark aria-hidden="true" />}
        </InfoButton>
      </Heading>
      <Panel {...popover.popoverProps} aria-labelledby={titleId}>
        <Title id={titleId}>How credibility works</Title>
        <Levels>
          {SOURCE_TIERS.map(tier => (
            <Level key={tier}>
              <dt>{CREDIBILITY_LABELS[tier]}</dt>
              <dd>{explanations[tier]}</dd>
            </Level>
          ))}
        </Levels>
        <Footnote>
          Set by admins. Affects evidence weight, not visibility.
        </Footnote>
      </Panel>
    </>
  );
}

const Heading = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
`;

const InfoButton = styled.button<{ $text: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  border-radius: 50%;
  color: ${({ $text }) => ($text ? "#1c4ab8" : COLORS.mutedText)};
  font-size: 12.5px;
  font-weight: 400;

  &[aria-expanded="true"] {
    color: #3f3f46;
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.actionNavy};
    outline-offset: 3px;
  }
`;

const InfoMark = styled.span`
  display: block;
  width: 15.2px;
  height: 15.2px;
  background: currentColor;
  mask: url(${InfoIcon.src}) center / contain no-repeat;
`;

const Panel = styled.div`
  ${popoverSurface}
  width: 280px;
  max-width: calc(100vw - 24px);
  padding: 14px 16px;
  border: 1px solid #e4e4e7;
  border-radius: 10px;
  box-shadow:
    0 1px 1.5px rgba(0, 0, 0, 0.04),
    0 8px 12px rgba(0, 0, 0, 0.08);
  text-align: left;
  white-space: normal;
  font-weight: 400;

  &:popover-open {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
`;

const Title = styled.h2`
  margin: 0;
  color: #18181b;
  font-size: 14px;
  font-weight: 500;
  line-height: 19px;
`;

const Levels = styled.dl`
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
`;

const Level = styled.div`
  display: grid;
  grid-template-columns: 58px minmax(0, 1fr);
  gap: 12px;
  font-size: 13px;
  line-height: 19px;

  dt {
    color: #18181b;
    font-weight: 500;
  }

  dd {
    margin: 0;
    color: #52525b;
  }
`;

const Footnote = styled.p`
  margin: 0;
  padding-top: 10px;
  border-top: 1px solid #f0f0f2;
  color: #71717a;
  font-size: 12.5px;
  line-height: 18px;
`;
