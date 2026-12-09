"use client";

import type { KeyboardEvent } from "react";
import type { PanelConfirm } from "./PersonPanel";
import type { PeopleTab, PersonRecord } from "./view";
import { Fragment, useEffect, useRef, useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import BanIcon from "@/assets/icons/ban.svg";
import CheckSuccessIcon from "@/assets/icons/check-success.svg";
import MoreIcon from "@/assets/icons/more.svg";
import PersonIcon from "@/assets/icons/person.svg";
import ShieldIcon from "@/assets/icons/shield.svg";
import CrawlIcon from "@/assets/icons/source-crawl.svg";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import COLORS from "@/styles/colors";
import {
  AtlasDangerButton,
  AtlasPrimaryButton,
  AtlasQuietButton,
  AtlasTextButton,
} from "@/styles/controls";
import { popoverSurface } from "@/styles/popover";
import AccessTag from "./AccessTag";
import PersonAvatar from "./PersonAvatar";
import { accessStatus, displayName, formatShortDate, rowDate } from "./view";

export type RowAction =
  | "approve"
  | "decline"
  | "restore"
  | "make-admin"
  | "remove-admin"
  | "revoke"
  | "resend-invite"
  | "cancel-invite";

type RowConfirm = "decline" | "cancel-invite";

type PersonRowProps = {
  person: PersonRecord;
  tab: PeopleTab;
  isSelf: boolean;
  selected: boolean;
  now: string;
  busy: boolean;
  onOpen: (person: PersonRecord, confirm?: PanelConfirm) => void;
  onAction: (action: RowAction, person: PersonRecord) => void;
};

export default function PersonRow({
  person,
  tab,
  isSelf,
  selected,
  now,
  busy,
  onOpen,
  onAction,
}: PersonRowProps) {
  // Declining and cancelling an invite confirm in the row; revoking confirms
  // in the panel (Figma).
  const [confirm, setConfirm] = useState<RowConfirm | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);
  const status = accessStatus(person);
  const name = displayName(person);

  useEffect(() => {
    if (confirm) {
      cancelRef.current?.focus();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      actionsRef.current?.querySelector<HTMLElement>("button")?.focus();
    }
  }, [confirm]);

  const cancel = () => {
    returnFocus.current = true;
    setConfirm(null);
  };

  const handleConfirmKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  };

  const menuItems = (): RowMenuItem[] => {
    const viewProfile: RowMenuItem = {
      label: "View profile",
      icon: PersonIcon,
      onSelect: () => onOpen(person),
    };

    if (isSelf) return [viewProfile];

    switch (status) {
      case "pending":
        return [
          viewProfile,
          {
            label: "Approve",
            icon: CheckSuccessIcon,
            onSelect: () => onAction("approve", person),
          },
          {
            label: "Decline",
            icon: BanIcon,
            danger: true,
            onSelect: () => setConfirm("decline"),
          },
        ];
      case "admin":
        return [
          viewProfile,
          {
            label: "Remove admin",
            icon: ShieldIcon,
            shortcut: "A",
            onSelect: () => onAction("remove-admin", person),
          },
        ];
      case "member":
        return [
          viewProfile,
          {
            label: "Make admin",
            icon: ShieldIcon,
            shortcut: "A",
            onSelect: () => onAction("make-admin", person),
          },
          {
            label: "Revoke access",
            icon: BanIcon,
            danger: true,
            onSelect: () => onOpen(person, "revoke"),
          },
        ];
      case "invited":
        return [
          viewProfile,
          {
            label: "Resend invite",
            icon: CrawlIcon,
            onSelect: () => onAction("resend-invite", person),
          },
          {
            label: "Cancel invite",
            icon: BanIcon,
            danger: true,
            onSelect: () => setConfirm("cancel-invite"),
          },
        ];
      default:
        return [viewProfile];
    }
  };

  const actions = () => {
    if (status === "revoked" && !isSelf) {
      return (
        <AtlasQuietButton
          aria-disabled={busy}
          onClick={() => onAction("restore", person)}
          type="button"
        >
          Restore
        </AtlasQuietButton>
      );
    }

    if (status === "pending" && tab === "requests" && !isSelf) {
      return (
        <RequestActions>
          <AtlasTextButton
            aria-disabled={busy}
            onClick={() => setConfirm("decline")}
            type="button"
          >
            Decline
          </AtlasTextButton>
          <AtlasPrimaryButton
            aria-disabled={busy}
            onClick={() => onAction("approve", person)}
            type="button"
          >
            Approve
          </AtlasPrimaryButton>
        </RequestActions>
      );
    }

    return (
      <RowMenu busy={busy} items={menuItems()} label={`Actions for ${name}`} />
    );
  };

  const date = rowDate(person, tab);

  return (
    <Row $selected={selected} data-person-id={person.userId}>
      <NameCell>
        <PersonAvatar person={person} size={32} />
        <Lines>
          <Name
            aria-current={selected || undefined}
            data-row-open
            onClick={() => onOpen(person)}
            type="button"
          >
            {name}
            {isSelf && " (you)"}
          </Name>
          {person.email && name !== person.email && <Sub>{person.email}</Sub>}
        </Lines>
      </NameCell>
      <Lines>
        <Org $missing={!person.organization}>{person.organization ?? "—"}</Org>
        {person.role && <Sub>{person.role}</Sub>}
      </Lines>
      {confirm ? (
        <>
          {tab === "requests" && (
            <Cell>
              <AccessTag status={status} />
            </Cell>
          )}
          <ConfirmCell
            $span={tab === "requests" ? 2 : 3}
            onKeyDown={handleConfirmKeyDown}
          >
            <Question>
              {confirm === "decline"
                ? "Decline?"
                : "Cancel the app access granted by this invite?"}
            </Question>
            <CancelButton ref={cancelRef} onClick={cancel} type="button">
              Cancel
            </CancelButton>
            <AtlasDangerButton
              aria-disabled={busy}
              onClick={() => {
                if (busy) return;
                setConfirm(null);
                onAction(confirm, person);
              }}
              type="button"
            >
              {confirm === "decline" ? "Decline" : "Cancel invite"}
            </AtlasDangerButton>
          </ConfirmCell>
        </>
      ) : (
        <>
          <Cell>
            <AccessTag status={status} />
          </Cell>
          <DateCell>{date ? formatShortDate(date, now) : "—"}</DateCell>
          <Actions ref={actionsRef} data-row-actions>
            {actions()}
          </Actions>
        </>
      )}
    </Row>
  );
}

const Row = styled.div<{ $selected: boolean }>`
  position: relative;
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
  padding: 12px 8px;
  border-bottom: 1px solid ${COLORS.rdRowDivider};
  background: ${({ $selected }) =>
    $selected ? COLORS.atlasSelected : "transparent"};

  &:hover {
    background: ${({ $selected }) =>
      $selected ? COLORS.atlasSelected : COLORS.atlasPanel};
  }
`;

const NameCell = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
`;

const Lines = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
`;

const ellipsis = `
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// The whole row opens the panel: the name's hit area stretches over it, and
// the action cells sit above that.
const Name = styled.button`
  ${ellipsis}
  padding: 0;
  border: 0;
  background: none;
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;

  &::after {
    content: "";
    position: absolute;
    inset: 0;
  }

  &:focus-visible {
    outline: none;
  }

  &:focus-visible::after {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: -2px;
  }
`;

const Sub = styled.span`
  ${ellipsis}
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
`;

const Org = styled.span<{ $missing: boolean }>`
  ${ellipsis}
  color: ${({ $missing }) =>
    $missing ? COLORS.rdTextFaint : COLORS.rdTextBody};
  font-size: 13.5px;
`;

const Cell = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
`;

const DateCell = styled(Cell)`
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
  white-space: nowrap;
`;

const Actions = styled.div`
  position: relative;
  z-index: 1;
  display: flex;
  justify-content: flex-end;
`;

const RequestActions = styled.div`
  display: flex;
  gap: 6px;
`;

const ConfirmCell = styled.div<{ $span: number }>`
  position: relative;
  z-index: 1;
  display: flex;
  grid-column: span ${({ $span }) => $span};
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
`;

const Question = styled.span`
  color: ${COLORS.rdTextInk};
  font-size: 13.5px;
  font-weight: 500;
  white-space: nowrap;
`;

const CancelButton = styled(AtlasTextButton)`
  font-size: 13.5px;
`;

type RowMenuItem = {
  label: string;
  icon: string;
  onSelect: () => void;
  shortcut?: string;
  danger?: boolean;
};

type RowMenuProps = {
  label: string;
  items: RowMenuItem[];
  busy?: boolean;
};

function RowMenu({ label, items, busy }: RowMenuProps) {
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
        <Image src={MoreIcon} alt="" width={30} height={30} />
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
              <Image src={item.icon} alt="" width={16} height={16} />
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
    background: ${COLORS.rdTintNeutral};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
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
  gap: 12px;
  width: 100%;
  padding: 7px 14px;
  border: 0;
  background: none;
  color: ${({ $danger }) =>
    $danger ? COLORS.atlasDangerText : COLORS.rdTextInk};
  font: inherit;
  font-size: 14px;
  line-height: normal;
  text-align: left;
  cursor: pointer;
  outline: none;

  &:hover,
  &:focus-visible {
    background: ${COLORS.rdTintNeutral};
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
