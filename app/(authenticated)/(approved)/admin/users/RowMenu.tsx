"use client";

import type { KeyboardEvent } from "react";
import { Fragment, useEffect, useRef } from "react";
import Image from "next/image";
import styled from "styled-components";
import MoreIcon from "@/assets/icons/atlas/more.svg";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import COLORS from "@/styles/colors";
import { popoverSurface } from "@/styles/popover";

export type RowMenuItem = {
  label: string;
  // Optional; items without one keep the text lined up.
  icon?: string;
  onSelect: () => void;
  // A letter that triggers the item while the menu is open.
  shortcut?: string;
  // Destructive items go last, in red, after a divider.
  danger?: boolean;
};

type RowMenuProps = {
  label: string;
  items: RowMenuItem[];
  // Shown as unavailable while another action runs; stays focusable.
  busy?: boolean;
};

export default function RowMenu({ label, items, busy }: RowMenuProps) {
  const menu = useAnchoredPopover({ align: "end" });
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (menu.isOpen) itemRefs.current[0]?.focus({ preventScroll: true });
  }, [menu.isOpen]);

  const select = (item: RowMenuItem) => {
    menu.close();
    // Back on the trigger, unless the item moves focus somewhere else.
    menu.anchorRef.current?.focus();
    item.onSelect();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = itemRefs.current.findIndex(
      item => item === document.activeElement,
    );
    const focusAt = (index: number) => {
      event.preventDefault();
      itemRefs.current[index]?.focus({ preventScroll: true });
    };

    switch (event.key) {
      case "ArrowDown":
        return focusAt((current + 1) % items.length);
      case "ArrowUp":
        return focusAt((current - 1 + items.length) % items.length);
      case "Home":
        return focusAt(0);
      case "End":
        return focusAt(items.length - 1);
      case "Escape":
        menu.anchorRef.current?.focus();
        return;
      case "Tab":
        menu.close();
        return;
    }

    if (event.metaKey || event.ctrlKey || event.altKey) return;

    const shortcut = items.find(
      item => item.shortcut?.toLowerCase() === event.key.toLowerCase(),
    );
    if (shortcut) {
      event.preventDefault();
      select(shortcut);
    }
  };

  return (
    <>
      <Trigger
        {...menu.anchorProps}
        aria-expanded={menu.isOpen}
        aria-haspopup="menu"
        aria-label={label}
        aria-disabled={busy}
        type="button"
      >
        <Image src={MoreIcon} alt="" width={20} height={20} />
      </Trigger>
      <Menu
        {...menu.popoverProps}
        aria-label={label}
        onKeyDown={handleKeyDown}
        role="menu"
      >
        {items.map((item, index) => (
          <Fragment key={item.label}>
            {item.danger && index > 0 && <Divider role="separator" />}
            <Item
              ref={element => {
                itemRefs.current[index] = element;
              }}
              $danger={item.danger}
              aria-keyshortcuts={item.shortcut}
              onClick={() => select(item)}
              role="menuitem"
              tabIndex={-1}
              type="button"
            >
              {item.icon ? (
                <Image src={item.icon} alt="" width={16} height={16} />
              ) : (
                <IconSpace />
              )}
              {item.label}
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
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin: -4px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: none;
  cursor: pointer;

  &:hover,
  &[aria-expanded="true"] {
    background: ${COLORS.atlasNeutral};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.atlasAccent};
    outline-offset: 0;
  }

  &[aria-disabled="true"] {
    cursor: progress;
    opacity: 0.5;
  }
`;

const Menu = styled.div`
  ${popoverSurface}
  width: 230px;
  padding: 6px 0;
  border-color: ${COLORS.atlasBorder};
  border-radius: 10px;
  box-shadow:
    0 1px 1.5px rgba(0, 0, 0, 0.04),
    0 8px 12px rgba(0, 0, 0, 0.08);
  color: ${COLORS.atlasInk};

  &:popover-open {
    display: flex;
    flex-direction: column;
  }
`;

const Item = styled.button<{ $danger?: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 7px 14px;
  border: 0;
  background: none;
  color: ${({ $danger }) =>
    $danger ? COLORS.atlasDangerText : COLORS.atlasInk};
  font: inherit;
  font-size: 14px;
  line-height: normal;
  text-align: left;
  cursor: pointer;
  outline: none;

  &:hover,
  &:focus-visible {
    background: ${COLORS.atlasNeutral};
  }
`;

const Shortcut = styled.span`
  margin-left: auto;
  color: ${COLORS.atlasTertiary};
  font-size: 13px;
`;

const Divider = styled.hr`
  margin: 6px 0;
  border: 0;
  border-top: 1px solid ${COLORS.atlasMenuDivider};
`;

const IconSpace = styled.span`
  width: 16px;
  flex-shrink: 0;
`;
