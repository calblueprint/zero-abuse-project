"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import styled, { css } from "styled-components";
import AtlasIcon from "@/components/AtlasIcon";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import COLORS from "@/styles/colors";
import { atlasFieldBox } from "@/styles/controls";
import { popoverSurface } from "@/styles/popover";

export type SelectOption = {
  value: string;
  label: string;
  description?: string;
};

type SelectMenuProps = {
  options: readonly SelectOption[];
  // Controlled (value + onChange) or uncontrolled (defaultValue).
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  // Posts the value with a surrounding form.
  name?: string;
  placeholder?: string;
  variant?: "field" | "pill" | "atlas-field" | "atlas-pill" | "panel";
  renderLabel?: (option: SelectOption) => ReactNode;
  // Visible prefix inside the pill, e.g. "Sort".
  pillLabel?: string;
  id?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  disabled?: boolean;
};

export default function SelectMenu({
  options,
  value,
  defaultValue = "",
  onChange,
  name,
  placeholder,
  variant = "field",
  renderLabel,
  pillLabel,
  id,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  disabled = false,
}: SelectMenuProps) {
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const selectedValue = value ?? uncontrolledValue;
  const selected = options.find(option => option.value === selectedValue);
  const isField = variant !== "pill" && variant !== "atlas-pill";
  const isAtlas = variant === "atlas-field" || variant === "atlas-pill";
  const popover = useAnchoredPopover({
    align: isField ? "start" : "end",
    matchWidth: isField,
  });
  const optionRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Start keyboard users on the chosen option.
  useEffect(() => {
    if (!popover.isOpen) return;

    const index = Math.max(
      options.findIndex(option => option.value === selectedValue),
      0,
    );
    optionRefs.current[index]?.focus({ preventScroll: true });
  }, [popover.isOpen, options, selectedValue]);

  const choose = (nextValue: string) => {
    if (value === undefined) {
      setUncontrolledValue(nextValue);
    }
    onChange?.(nextValue);
    popover.close();
    popover.anchorRef.current?.focus();
  };

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = optionRefs.current.findIndex(
      option => option === document.activeElement,
    );
    const focusAt = (index: number) => {
      event.preventDefault();
      optionRefs.current[index]?.focus({ preventScroll: true });
    };

    switch (event.key) {
      case "ArrowDown":
        return focusAt(Math.min(current + 1, options.length - 1));
      case "ArrowUp":
        return focusAt(Math.max(current - 1, 0));
      case "Home":
        return focusAt(0);
      case "End":
        return focusAt(options.length - 1);
      case "Enter":
      case " ":
        event.preventDefault();
        if (current >= 0) choose(options[current].value);
        return;
      case "Tab":
        popover.close();
        return;
    }
  };

  const Trigger = isField
    ? isAtlas
      ? AtlasFieldTrigger
      : FieldTrigger
    : isAtlas
      ? AtlasPillTrigger
      : PillTrigger;

  return (
    <>
      <Trigger
        {...popover.anchorProps}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-labelledby={labelledBy && id ? `${labelledBy} ${id}` : undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        $invalid={invalid}
        $panel={variant === "panel"}
      >
        {isField ? (
          <>
            <FieldValue $placeholder={!selected}>
              {selected && renderLabel
                ? renderLabel(selected)
                : (selected?.label ?? placeholder)}
            </FieldValue>
            <AtlasIcon
              name="down"
              size={variant === "panel" ? 16 : isAtlas ? 14 : 12}
              color={isAtlas ? COLORS.rdTextSecondary : COLORS.secondaryText}
            />
          </>
        ) : (
          <>
            <PillLabel $atlas={isAtlas}>{pillLabel}</PillLabel>
            <PillValue $atlas={isAtlas}>
              {selected?.label ?? placeholder}
            </PillValue>
            <AtlasIcon
              name="down"
              size={14}
              color={isAtlas ? COLORS.rdTextSecondary : COLORS.secondaryText}
            />
          </>
        )}
      </Trigger>
      {name && <input type="hidden" name={name} value={selectedValue} />}
      <Menu
        {...popover.popoverProps}
        role="listbox"
        aria-labelledby={labelledBy}
        $atlas={isAtlas}
        $minWidth={isField ? undefined : 200}
        $panel={variant === "panel"}
        onKeyDown={handleListKeyDown}
      >
        {options.map((option, index) => {
          const isSelected = option.value === selectedValue;

          return (
            <Option
              key={option.value}
              ref={element => {
                optionRefs.current[index] = element;
              }}
              role="option"
              tabIndex={-1}
              $atlas={isAtlas}
              aria-selected={isSelected}
              $panel={variant === "panel"}
              onClick={() => choose(option.value)}
            >
              <OptionText>
                {renderLabel ? (
                  renderLabel(option)
                ) : (
                  <OptionLabel>{option.label}</OptionLabel>
                )}
                {option.description && (
                  <OptionDescription>{option.description}</OptionDescription>
                )}
              </OptionText>
              {isSelected && (
                <AtlasIcon
                  name="check"
                  size={14}
                  color={isAtlas ? COLORS.rdTextInk : COLORS.inkText}
                />
              )}
            </Option>
          );
        })}
      </Menu>
    </>
  );
}

const triggerReset = css`
  display: flex;
  align-items: center;
  border-style: solid;
  background: ${COLORS.surface};
  color: ${COLORS.inkText};
  font: inherit;
  text-align: left;
  cursor: pointer;
`;

export const fieldBox = css<{ $invalid?: boolean }>`
  height: 44px;
  padding: 0 16px;
  border: 1px solid
    ${({ $invalid }) => ($invalid ? COLORS.error : COLORS.borderControl)};
  border-radius: 12px;
  font-size: 14px;
  line-height: 20px;

  &:focus-visible {
    border-color: ${COLORS.actionNavy};
    outline: none;
    box-shadow: 0 0 0 0.5px ${COLORS.actionNavy};
  }
`;

const FieldTrigger = styled.button<{ $invalid?: boolean; $panel?: boolean }>`
  ${triggerReset}
  ${fieldBox}
  gap: 8px;
  width: 100%;
  ${({ $panel }) =>
    $panel &&
    css`
      height: 37px;
      padding: 0 12px;
      border-radius: 10px;
      font-size: 13.5px;
      line-height: 17px;
    `}

  &:disabled {
    background: #f4f4f5;
    color: #71717a;
    cursor: not-allowed;
  }
`;

const AtlasFieldTrigger = styled.button<{ $invalid?: boolean }>`
  ${triggerReset}
  ${atlasFieldBox}
  gap: 6px;
  width: 100%;
  min-height: 33px;
`;

const FieldValue = styled.span<{ $placeholder: boolean }>`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: ${({ $placeholder }) =>
    $placeholder ? COLORS.mutedText : COLORS.inkText};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const PillTrigger = styled.button<{ $invalid?: boolean }>`
  ${triggerReset}
  flex-shrink: 0;
  gap: 6px;
  height: 36px;
  padding: 0 12px 0 16px;
  border-width: 1px;
  border-color: ${COLORS.borderControl};
  border-radius: 999px;
  font-size: 14px;
  line-height: 20px;
  white-space: nowrap;
`;

const AtlasPillTrigger = styled(PillTrigger)`
  height: 40px;
  padding: 0 14px;
  border-color: ${COLORS.rdBorder};

  &:hover {
    background: ${COLORS.rdPanelRail};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const PillLabel = styled.span<{ $atlas?: boolean }>`
  color: ${({ $atlas }) =>
    $atlas ? COLORS.rdTextSecondary : COLORS.secondaryText};
`;

const PillValue = styled.span<{ $atlas?: boolean }>`
  color: ${({ $atlas }) => ($atlas ? COLORS.rdTextInk : COLORS.inkText)};
  font-weight: 500;
`;

const Menu = styled.div<{
  $minWidth?: number;
  $atlas?: boolean;
  $panel?: boolean;
}>`
  ${popoverSurface}
  min-width: ${({ $minWidth }) => ($minWidth ? `${$minWidth}px` : "0")};
  padding: 8px;
  border-radius: 14px;
  box-shadow: 0 24px 32px rgba(0, 0, 0, 0.16);
  ${({ $panel }) =>
    $panel &&
    css`
      padding: 6px;
      border: 1px solid #e4e4e7;
      border-radius: 10px;
      box-shadow:
        0 1px 1.5px rgba(0, 0, 0, 0.04),
        0 8px 12px rgba(0, 0, 0, 0.08);
    `}

  &:popover-open {
    display: flex;
    flex-direction: column;
    gap: ${({ $panel }) => ($panel ? "1px" : "2px")};
  }

  ${({ $atlas }) =>
    $atlas &&
    css`
      padding: 6px;
      border-color: ${COLORS.rdBorder};
      border-radius: 10px;
      box-shadow:
        0 1px 1.5px rgba(0, 0, 0, 0.04),
        0 8px 12px rgba(0, 0, 0, 0.08);
    `}
`;

const Option = styled.div<{ $atlas?: boolean; $panel?: boolean }>`
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: ${({ $atlas }) => ($atlas ? "7px 8px" : "10px 12px")};
  border-radius: ${({ $atlas }) => ($atlas ? "8px" : "10px")};
  cursor: pointer;
  outline: none;
  ${({ $panel }) =>
    $panel &&
    css`
      min-height: 51px;
      padding: 8px 10px;
      border-radius: 8px;

      & > div > span:first-child {
        font-size: 13.5px;
        line-height: 17px;
      }

      & > div > span:last-child:not(:first-child) {
        color: #71717a;
        font-size: 12.5px;
        line-height: 16px;
      }
    `}

  &:hover,
  &:focus-visible,
  &[aria-selected="true"] {
    background: ${({ $atlas }) => ($atlas ? COLORS.rdTintNeutral : COLORS.canvas)};
  }
`;

const OptionText = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

const OptionLabel = styled.span`
  color: ${COLORS.inkText};
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
`;

const OptionDescription = styled.span`
  color: ${COLORS.secondaryText};
  font-size: 13px;
  line-height: 18px;
`;
