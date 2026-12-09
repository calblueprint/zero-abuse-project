"use client";

import type { ComponentPropsWithRef, KeyboardEvent, ReactNode } from "react";
import { Fragment, useEffect, useRef } from "react";
import Image from "next/image";
import styled from "styled-components";
import MoreIcon from "@/assets/icons/more.svg";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import COLORS from "@/styles/colors";
import { popoverSurface } from "@/styles/popover";

export type MoreMenuItem = {
  label: string;
  onSelect: () => void;
  // A letter that picks the item while the menu is open.
  shortcut?: string;
  // Destructive: red, after a divider.
  danger?: boolean;
  // Starts a new group, after a divider.
  dividerBefore?: boolean;
  // Shown on hover, e.g. "Coming soon".
  hint?: string;
  disabled?: boolean;
};

// Anchored action menu. Defaults to the ··· trigger in research headers.
export default function MoreMenu({
  label,
  items,
  busy,
  renderTrigger,
}: {
  label: string;
  items: MoreMenuItem[];
  busy?: boolean;
  renderTrigger?: (props: ComponentPropsWithRef<"button">) => ReactNode;
}) {
  const menu = useAnchoredPopover({ align: "end" });
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (menu.isOpen) itemRefs.current[0]?.focus({ preventScroll: true });
  }, [menu.isOpen]);

  const select = (item: MoreMenuItem) => {
    if (item.disabled) return;
    menu.close();
    menu.anchorRef.current?.focus();
    item.onSelect();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = itemRefs.current.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    const focusAt = (index: number) => {
      event.preventDefault();
      itemRefs.current[index]?.focus({ preventScroll: true });
    };

    if (event.key === "ArrowDown") return focusAt((current + 1) % items.length);
    if (event.key === "ArrowUp") {
      return focusAt((current - 1 + items.length) % items.length);
    }
    if (event.key === "Escape") return menu.anchorRef.current?.focus();
    if (event.key === "Tab") return menu.close();
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    const match = items.find(
      item => item.shortcut?.toLowerCase() === event.key.toLowerCase(),
    );
    if (match) {
      event.preventDefault();
      select(match);
    }
  };

  const triggerProps = {
    ...menu.anchorProps,
    "aria-disabled": busy || undefined,
    "aria-expanded": menu.isOpen,
    "aria-haspopup": "menu",
    "aria-label": label,
    type: "button",
  } satisfies ComponentPropsWithRef<"button">;

  return (
    <>
      {renderTrigger ? (
        renderTrigger(triggerProps)
      ) : (
        <Trigger {...triggerProps}>
          <Image src={MoreIcon} alt="" width={24} height={24} />
        </Trigger>
      )}
      <Menu
        {...menu.popoverProps}
        aria-label={label}
        onKeyDown={handleKeyDown}
        role="menu"
      >
        {items.map((item, index) => (
          <Fragment key={item.label}>
            {(item.danger || item.dividerBefore) && index > 0 && (
              <Divider role="separator" />
            )}
            <Item
              ref={element => {
                itemRefs.current[index] = element;
              }}
              $danger={item.danger}
              aria-disabled={item.disabled || undefined}
              aria-keyshortcuts={item.shortcut}
              onClick={() => select(item)}
              role="menuitem"
              tabIndex={-1}
              title={item.hint}
              type="button"
            >
              {item.label}
              {item.disabled && item.hint && <Shortcut>{item.hint}</Shortcut>}
              {item.shortcut && <Shortcut>{item.shortcut}</Shortcut>}
            </Item>
          </Fragment>
        ))}
      </Menu>
    </>
  );
}

const Trigger = styled.button`
  display: inline-flex;
  padding: 3px 8px;
  border: 0;
  border-radius: 999px;
  background: none;
  cursor: pointer;

  &:hover,
  &[aria-expanded="true"] {
    background: ${COLORS.rdTintNeutral};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
  }

  &[aria-disabled="true"] {
    cursor: progress;
    opacity: 0.5;
  }
`;

const Menu = styled.div`
  ${popoverSurface}
  width: 240px;
  padding: 6px 0;
  border-color: ${COLORS.rdBorder};
  border-radius: 10px;
  box-shadow:
    0 1px 1.5px rgba(0, 0, 0, 0.04),
    0 8px 12px rgba(0, 0, 0, 0.08);
  color: ${COLORS.rdTextInk};

  &:popover-open {
    display: flex;
    flex-direction: column;
  }
`;

const Item = styled.button<{ $danger?: boolean }>`
  display: flex;
  align-items: center;
  width: 100%;
  padding: 7px 14px;
  border: 0;
  background: none;
  color: ${({ $danger }) =>
    $danger ? COLORS.atlasDangerText : COLORS.rdTextInk};
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
  outline: none;

  &:hover,
  &:focus-visible {
    background: ${COLORS.rdTintNeutral};
  }

  &[aria-disabled="true"] {
    color: ${COLORS.rdTextSubtle};
    cursor: default;
  }
`;

const Shortcut = styled.span`
  margin-left: auto;
  color: ${COLORS.rdTextFaint};
  font-size: 13px;
`;

const Divider = styled.hr`
  margin: 6px 0;
  border: 0;
  border-top: 1px solid ${COLORS.atlasMenuDivider};
`;
