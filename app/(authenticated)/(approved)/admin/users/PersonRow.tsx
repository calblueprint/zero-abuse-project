"use client";

import type { KeyboardEvent } from "react";
import type { PanelConfirm } from "./PersonPanel";
import type { RowMenuItem } from "./RowMenu";
import type { PeopleTab, PersonRecord } from "./view";
import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import BanIcon from "@/assets/icons/atlas/ban.svg";
import CheckSuccessIcon from "@/assets/icons/atlas/check-success.svg";
import PersonIcon from "@/assets/icons/atlas/person.svg";
import ShieldIcon from "@/assets/icons/atlas/shield.svg";
import COLORS from "@/styles/colors";
import {
  AtlasDangerButton,
  AtlasPrimaryButton,
  AtlasQuietButton,
  AtlasTextButton,
} from "@/styles/controls";
import AccessTag from "./AccessTag";
import PersonAvatar from "./PersonAvatar";
import RowMenu from "./RowMenu";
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
  // Open in the side panel.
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
    // Your own access can't be changed here.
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
              {confirm === "decline" ? "Decline?" : "Cancel this invite?"}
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

export const Row = styled.div<{ $selected: boolean }>`
  position: relative;
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
  padding: 12px 8px;
  border-bottom: 1px solid ${COLORS.atlasDivider};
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
  color: ${COLORS.atlasInk};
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
    outline: 2px solid ${COLORS.atlasAccent};
    outline-offset: -2px;
  }
`;

const Sub = styled.span`
  ${ellipsis}
  color: ${COLORS.atlasSecondary};
  font-size: 12.5px;
`;

const Org = styled.span<{ $missing: boolean }>`
  ${ellipsis}
  color: ${({ $missing }) =>
    $missing ? COLORS.atlasTertiary : COLORS.atlasInkSoft};
  font-size: 13.5px;
`;

const Cell = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
`;

const DateCell = styled(Cell)`
  color: ${COLORS.atlasSecondary};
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
  color: ${COLORS.atlasInk};
  font-size: 13.5px;
  font-weight: 500;
  white-space: nowrap;
`;

const CancelButton = styled(AtlasTextButton)`
  font-size: 13.5px;
`;
