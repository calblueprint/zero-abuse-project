"use client";

import type { KeyboardEvent, Ref } from "react";
import type { RowAction } from "./PersonRow";
import type { DetailsChanges, DetailsDraft, PersonRecord } from "./view";
import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import { onboardingFieldLimits } from "@/actions/onboarding/validation";
import CloseIcon from "@/assets/icons/close.svg";
import EditIcon from "@/assets/icons/edit.svg";
import SelectMenu from "@/components/SelectMenu";
import COLORS from "@/styles/colors";
import {
  AtlasDangerButton,
  atlasFieldBox,
  AtlasPrimaryButton,
  AtlasQuietButton,
  AtlasTextButton,
} from "@/styles/controls";
import AccessTag from "./AccessTag";
import PersonAvatar from "./PersonAvatar";
import {
  accessStatus,
  detailsChanges,
  detailsDraft,
  displayName,
  formatLongDate,
} from "./view";

export type PanelConfirm = "revoke" | "decline" | "cancel-invite";

const CONFIRMS: Record<
  PanelConfirm,
  { question: (name: string) => string; button: string }
> = {
  revoke: { question: name => `Revoke ${name}’s access?`, button: "Revoke" },
  decline: {
    question: name => `Decline ${name}’s request?`,
    button: "Decline",
  },
  "cancel-invite": {
    question: () => "Cancel the app access granted by this invite?",
    button: "Cancel invite",
  },
};

const ACCESS_OPTIONS = [
  { value: "member", label: "Member" },
  { value: "admin", label: "Admin" },
];

type PersonPanelProps = {
  person: PersonRecord;
  isSelf: boolean;
  busy: boolean;
  notice: string | null;
  initialConfirm?: PanelConfirm;
  leaving: boolean;
  onLeave: (proceed: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
  onAction: (action: RowAction, person: PersonRecord) => void;
  onSave: (changes: DetailsChanges, onSaved: () => void) => void;
};

export default function PersonPanel({
  person,
  isSelf,
  busy,
  notice,
  initialConfirm,
  leaving,
  onLeave,
  onDirtyChange,
  onClose,
  onAction,
  onSave,
}: PersonPanelProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<DetailsDraft>(() => detailsDraft(person));
  const [startDraft, setStartDraft] = useState(draft);
  const [confirm, setConfirm] = useState<PanelConfirm | null>(
    initialConfirm ?? null,
  );
  const panelRef = useRef<HTMLElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const organizationRef = useRef<HTMLInputElement>(null);
  const ids = useId();
  const status = accessStatus(person);
  const name = displayName(person);
  const firstName = person.firstName || name;
  const changes = editing ? detailsChanges(startDraft, draft) : {};
  const dirty = Object.keys(changes).length > 0;
  const canEditAccess = !isSelf && (status === "member" || status === "admin");

  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (
      event.key === "Escape" &&
      !(event.target as HTMLElement).closest(":popover-open")
    ) {
      event.preventDefault();
      onClose();
    }
  };

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  useEffect(() => {
    if (confirm || leaving) cancelRef.current?.focus();
  }, [confirm, leaving]);

  useEffect(() => {
    if (editing) organizationRef.current?.focus();
  }, [editing]);

  const startEditing = () => {
    setDraft(detailsDraft(person));
    setStartDraft(detailsDraft(person));
    setConfirm(null);
    setEditing(true);
  };

  const save = (afterSave?: () => void) =>
    onSave(changes, () => {
      setEditing(false);
      afterSave?.();
    });

  const act = (action: RowAction) => {
    setConfirm(null);
    onAction(action, person);
  };

  const footer = () => {
    if (leaving) {
      return (
        <>
          <LeaveQuestion>Save your changes before leaving?</LeaveQuestion>
          <Spacer />
          <AtlasTextButton onClick={() => onLeave(true)} type="button">
            Discard
          </AtlasTextButton>
          <AtlasQuietButton
            ref={cancelRef}
            onClick={() => onLeave(false)}
            type="button"
          >
            Keep editing
          </AtlasQuietButton>
          <AtlasPrimaryButton
            aria-disabled={busy}
            onClick={() => !busy && save(() => onLeave(true))}
            type="button"
          >
            Save changes
          </AtlasPrimaryButton>
        </>
      );
    }

    if (editing) {
      return (
        <>
          <Spacer />
          <AtlasQuietButton onClick={() => setEditing(false)} type="button">
            Cancel
          </AtlasQuietButton>
          <AtlasPrimaryButton
            aria-disabled={busy}
            disabled={!dirty}
            onClick={() => !busy && save()}
            type="button"
          >
            Save changes
          </AtlasPrimaryButton>
        </>
      );
    }

    if (confirm) {
      return (
        <>
          <Question>{CONFIRMS[confirm].question(firstName)}</Question>
          <ConfirmCancel
            ref={cancelRef}
            onClick={() => setConfirm(null)}
            type="button"
          >
            Cancel
          </ConfirmCancel>
          <AtlasDangerButton
            aria-disabled={busy}
            onClick={() => !busy && act(confirm)}
            type="button"
          >
            {CONFIRMS[confirm].button}
          </AtlasDangerButton>
        </>
      );
    }

    if (isSelf) return null;

    switch (status) {
      case "member":
        return (
          <>
            <DangerText onClick={() => setConfirm("revoke")} type="button">
              Revoke access
            </DangerText>
            <Spacer />
            <AtlasQuietButton
              aria-disabled={busy}
              onClick={() => !busy && act("make-admin")}
              type="button"
            >
              Make admin
            </AtlasQuietButton>
          </>
        );
      case "admin":
        return (
          <>
            <Spacer />
            <AtlasQuietButton
              aria-disabled={busy}
              onClick={() => !busy && act("remove-admin")}
              type="button"
            >
              Remove admin
            </AtlasQuietButton>
          </>
        );
      case "pending":
        return (
          <>
            <DangerText onClick={() => setConfirm("decline")} type="button">
              Decline
            </DangerText>
            <Spacer />
            <AtlasPrimaryButton
              aria-disabled={busy}
              onClick={() => !busy && act("approve")}
              type="button"
            >
              Approve
            </AtlasPrimaryButton>
          </>
        );
      case "invited":
        return (
          <>
            <DangerText
              onClick={() => setConfirm("cancel-invite")}
              type="button"
            >
              Cancel invite
            </DangerText>
            <Spacer />
            <AtlasQuietButton
              aria-disabled={busy}
              onClick={() => !busy && act("resend-invite")}
              type="button"
            >
              Resend invite
            </AtlasQuietButton>
          </>
        );
      case "revoked":
        return (
          <>
            <Spacer />
            <AtlasQuietButton
              aria-disabled={busy}
              onClick={() => !busy && act("restore")}
              type="button"
            >
              Restore
            </AtlasQuietButton>
          </>
        );
    }
  };

  const textField = (
    field: "organization" | "role",
    label: string,
    ref?: Ref<HTMLInputElement>,
  ) => (
    <Field>
      <FieldLabel htmlFor={`${ids}-${field}`}>{label}</FieldLabel>
      {editing ? (
        <Input
          ref={ref}
          id={`${ids}-${field}`}
          maxLength={onboardingFieldLimits[field]}
          onChange={event =>
            setDraft(current => ({ ...current, [field]: event.target.value }))
          }
          value={draft[field]}
        />
      ) : (
        <Value $missing={!person[field]}>{person[field] || "—"}</Value>
      )}
    </Field>
  );

  return (
    <Panel
      ref={panelRef}
      aria-label={`Person: ${name}`}
      onKeyDown={handleKeyDown}
      role="dialog"
      tabIndex={-1}
    >
      <Top>
        <Label>Person</Label>
        <EditButton
          $pressed={editing}
          aria-pressed={editing}
          onClick={editing ? () => setEditing(false) : startEditing}
          type="button"
        >
          <Image src={EditIcon} alt="" width={16} height={16} />
          Edit
        </EditButton>
        <CloseButton aria-label="Close" onClick={onClose} type="button">
          <Image src={CloseIcon} alt="" width={16} height={16} />
        </CloseButton>
      </Top>
      <Body>
        <Head>
          <PersonAvatar person={person} size={44} />
          <div>
            <Name>{name}</Name>
            {person.email && <Email>{person.email}</Email>}
          </div>
        </Head>
        <Details>
          {textField("organization", "Organization", organizationRef)}
          {textField("role", "Role")}
          <Field>
            <FieldLabel as="span" id={`${ids}-access`}>
              Access
            </FieldLabel>
            {editing && canEditAccess ? (
              <SelectMenu
                aria-labelledby={`${ids}-access`}
                id={`${ids}-access-select`}
                onChange={access =>
                  setDraft(current => ({
                    ...current,
                    access: access as DetailsDraft["access"],
                  }))
                }
                options={ACCESS_OPTIONS}
                renderLabel={option => (
                  <AccessTag status={option.value as DetailsDraft["access"]} />
                )}
                value={draft.access}
                variant="atlas-field"
              />
            ) : (
              <span>
                <AccessTag status={status} />
              </span>
            )}
          </Field>
          <Field>
            <FieldLabel as="span">
              {status === "pending" ? "Asked" : "Joined"}
            </FieldLabel>
            <Value $missing={!person.joinedAt}>
              {person.joinedAt ? formatLongDate(person.joinedAt) : "—"}
            </Value>
          </Field>
          {status === "revoked" && person.decidedAt && (
            <Field>
              <FieldLabel as="span">Revoked</FieldLabel>
              <Value $missing={false}>{formatLongDate(person.decidedAt)}</Value>
            </Field>
          )}
        </Details>
        {notice && <Notice role="alert">{notice}</Notice>}
      </Body>
      <Footer>{footer()}</Footer>
    </Panel>
  );
}

const EditButton = styled(AtlasTextButton)<{ $pressed: boolean }>`
  gap: 6px;
  padding: 4px 8px;
  background: ${({ $pressed }) => ($pressed ? COLORS.rdBorder : "transparent")};
  color: ${COLORS.rdTextInk};

  &:hover:not(:disabled) {
    background: ${({ $pressed }) =>
      $pressed ? COLORS.rdBorder : COLORS.rdTintNeutral};
  }
`;

const Head = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
`;

const Name = styled.h2`
  color: ${COLORS.rdTextInk};
  font-size: 20px;
  font-weight: 500;
  line-height: normal;
  overflow-wrap: anywhere;
`;

const Email = styled.p`
  margin-top: 2px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
  overflow-wrap: anywhere;
`;

const Details = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  border-radius: 14px;
  background: ${COLORS.atlasPanel};
`;

const Field = styled.div`
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  align-items: center;
  min-height: 21px;
  font-size: 13.5px;
`;

const FieldLabel = styled.label`
  color: ${COLORS.rdTextSubtle};
`;

const Value = styled.span<{ $missing: boolean }>`
  color: ${({ $missing }) => ($missing ? COLORS.rdTextFaint : COLORS.rdTextInk)};
  overflow-wrap: anywhere;
`;

const Input = styled.input`
  ${atlasFieldBox}
  width: 100%;
  min-width: 0;
`;

const Notice = styled.p`
  margin-top: 16px;
  padding: 10px 12px;
  border-radius: 10px;
  background: ${COLORS.tagRedTint};
  color: ${COLORS.tagRedText};
  font-size: 13px;
`;

const Spacer = styled.span`
  flex: 1;
`;

const Question = styled.p`
  flex: 1 1 160px;
  color: ${COLORS.rdTextInk};
  font-size: 13.5px;
  font-weight: 500;
`;

const LeaveQuestion = styled(Question)`
  flex-basis: 100%;
`;

const ConfirmCancel = styled(AtlasTextButton)`
  font-size: 13.5px;
`;

const DangerText = styled(AtlasTextButton)`
  padding-left: 0;
  color: ${COLORS.atlasDangerText};
  font-size: 13.5px;

  &:hover:not(:disabled) {
    background: none;
    text-decoration: underline;
  }
`;

const Panel = styled.aside`
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  width: min(460px, 100vw);
  padding: 16px 24px 24px 32px;
  border-left: 1px solid ${COLORS.rdBorder};
  background: ${COLORS.surface};
  box-shadow:
    -1px 0 2px rgba(0, 0, 0, 0.03),
    -8px 0 16px rgba(0, 0, 0, 0.06);
  color: ${COLORS.rdTextInk};
  outline: none;

  @media (max-width: 760px) {
    padding: 16px;
  }
`;

const Top = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

const Label = styled.p`
  flex: 1;
  font-size: 13px;
  font-weight: 500;
`;

const CloseButton = styled.button`
  display: inline-flex;
  padding: 4px;
  margin: -4px;
  border: 0;
  border-radius: 6px;
  background: none;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
  }
`;

const Body = styled.div`
  flex: 1;
  min-height: 0;
  padding-top: 20px;
  overflow-y: auto;
`;

const Footer = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-top: 14px;
  border-top: 1px solid ${COLORS.atlasMenuDivider};
`;
