"use client";

import type { PatternPriority } from "@/lib/library/pattern-filters";
import type { KeyboardEvent } from "react";
import { useEffect, useRef } from "react";
import Image from "next/image";
import styled, { css } from "styled-components";
import CheckIcon from "@/assets/icons/check.svg";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import { priorityOptions } from "@/lib/library/pattern-filters";
import COLORS from "@/styles/colors";
import { popoverSurface } from "@/styles/popover";

const TONES: Record<PatternPriority, { tint: string; text: string }> = {
  High: { tint: COLORS.rdTagHighTint, text: COLORS.rdTagHighText },
  Moderate: { tint: COLORS.rdTagModerateTint, text: COLORS.rdTagModerateText },
  Low: { tint: COLORS.tagBlueTint, text: COLORS.tagBlueText },
  Unassessed: { tint: COLORS.rdTagNeutralTint, text: COLORS.rdTagNeutralText },
};

export default function PriorityTag({
  priority,
  suffix = "",
}: {
  priority: PatternPriority;
  // "High priority" in a page header, "High" in lists.
  suffix?: string;
}) {
  const tone = TONES[priority];
  return (
    <Tag $tint={tone.tint} $text={tone.text}>
      {priority}
      {suffix}
    </Tag>
  );
}

// The header tag, which admins can change without going into edit mode.
export function PriorityMenu({
  priority,
  busy,
  onChange,
}: {
  priority: PatternPriority;
  busy: boolean;
  onChange: (priority: PatternPriority) => void;
}) {
  const menu = useAnchoredPopover();
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const tone = TONES[priority];

  useEffect(() => {
    if (!menu.isOpen) return;
    const current = priorityOptions.indexOf(priority);
    optionRefs.current[current]?.focus({ preventScroll: true });
  }, [menu.isOpen, priority]);

  const choose = (next: PatternPriority) => {
    menu.close();
    menu.anchorRef.current?.focus();
    if (next !== priority) onChange(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = optionRefs.current.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    const count = priorityOptions.length;
    const focusAt = (index: number) => {
      event.preventDefault();
      optionRefs.current[index]?.focus({ preventScroll: true });
    };

    if (event.key === "ArrowDown") focusAt((current + 1) % count);
    if (event.key === "ArrowUp") focusAt((current - 1 + count) % count);
    if (event.key === "Escape") menu.anchorRef.current?.focus();
    if (event.key === "Tab") menu.close();
  };

  return (
    <>
      <TagButton
        {...menu.anchorProps}
        $tint={tone.tint}
        $text={tone.text}
        aria-disabled={busy || undefined}
        aria-expanded={menu.isOpen}
        aria-haspopup="menu"
        aria-label={`Priority: ${priority}. Change priority`}
        type="button"
      >
        {priority} priority
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
          <path
            d="M3.5 5L7 8.5L10.5 5"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
        </svg>
      </TagButton>
      <Menu
        {...menu.popoverProps}
        aria-label="Priority"
        onKeyDown={handleKeyDown}
        role="menu"
      >
        {priorityOptions.map((option, index) => (
          <Option
            key={option}
            ref={element => {
              optionRefs.current[index] = element;
            }}
            aria-checked={option === priority}
            onClick={() => choose(option)}
            role="menuitemradio"
            tabIndex={-1}
            type="button"
          >
            <PriorityTag priority={option} />
            {option === priority && (
              <Image src={CheckIcon} alt="" width={14} height={14} />
            )}
          </Option>
        ))}
      </Menu>
    </>
  );
}

const tagStyle = css<{ $tint: string; $text: string }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  width: fit-content;
  padding: 2px 7px;
  border-radius: 4px;
  background: ${({ $tint }) => $tint};
  color: ${({ $text }) => $text};
  font-size: 13px;
  line-height: normal;
  white-space: nowrap;
`;

const Tag = styled.span<{ $tint: string; $text: string }>`
  ${tagStyle}
`;

const TagButton = styled.button<{ $tint: string; $text: string }>`
  ${tagStyle}
  border: 0;
  font: inherit;
  font-size: 13px;
  cursor: pointer;

  &:hover,
  &[aria-expanded="true"] {
    filter: brightness(0.97);
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }

  &[aria-disabled="true"] {
    cursor: progress;
    opacity: 0.6;
  }
`;

const Menu = styled.div`
  ${popoverSurface}
  width: 220px;
  padding: 6px;
  border-color: ${COLORS.rdBorder};
  border-radius: 10px;
  box-shadow:
    0 1px 1.5px rgba(0, 0, 0, 0.04),
    0 8px 12px rgba(0, 0, 0, 0.08);

  &:popover-open {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
`;

const Option = styled.button`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 0;
  border-radius: 10px;
  background: none;
  font: inherit;
  cursor: pointer;
  outline: none;

  &:hover,
  &:focus-visible,
  &[aria-checked="true"] {
    background: ${COLORS.rdTintNeutral};
  }
`;
