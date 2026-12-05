"use client";

import type { KeyboardEvent } from "react";
import type { RowMenuItem } from "./RowMenu";
import type { PeopleTab, PersonRecord } from "./view";
import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import BanIcon from "@/assets/icons/atlas/ban.svg";
import CheckSuccessIcon from "@/assets/icons/atlas/check-success.svg";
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
  "approve" | "decline" | "restore" | "make-admin" | "remove-admin" | "revoke";

type Confirm = "decline" | "revoke" | null;

type PersonRowProps = {
  person: PersonRecord;
  tab: PeopleTab;
  isSelf: boolean;
  now: string;
  busy: boolean;
  onAction: (action: RowAction, person: PersonRecord) => void;
};

export default function PersonRow({
  person,
  tab,
  isSelf,
  now,
  busy,
  onAction,
}: PersonRowProps) {
  const [confirm, setConfirm] = useState<Confirm>(null);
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
    switch (status) {
      case "pending":
        return [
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
          {
            label: "Remove admin",
            icon: ShieldIcon,
            shortcut: "A",
            onSelect: () => onAction("remove-admin", person),
          },
        ];
      case "member":
        return [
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
            onSelect: () => setConfirm("revoke"),
          },
        ];
      default:
        return [];
    }
  };

  const actions = () => {
    // Your own access can't be changed here.
    if (isSelf) return null;

    if (status === "revoked") {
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

    if (status === "pending" && tab === "requests") {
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
    <Row data-person-id={person.userId}>
      <NameCell>
        <PersonAvatar person={person} size={32} />
        <Lines>
          <Name>
            {name}
            {isSelf && " (you)"}
          </Name>
          {person.email && <Sub>{person.email}</Sub>}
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
                : `Revoke ${person.firstName || name}’s access?`}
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
              {confirm === "decline" ? "Decline" : "Revoke"}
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

export const Row = styled.div`
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
  padding: 12px 8px;
  border-bottom: 1px solid ${COLORS.atlasDivider};

  &:hover {
    background: ${COLORS.atlasPanel};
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

const Name = styled.span`
  ${ellipsis}
  color: ${COLORS.atlasInk};
  font-size: 14px;
  font-weight: 500;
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
  display: flex;
  justify-content: flex-end;
`;

const RequestActions = styled.div`
  display: flex;
  gap: 6px;
`;

const ConfirmCell = styled.div<{ $span: number }>`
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
