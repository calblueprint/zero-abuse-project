"use client";

import type { KeyboardEvent } from "react";
import type { InviteOutcome } from "./actions";
import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import ChipRemoveIcon from "@/assets/icons/atlas/chip-remove.svg";
import SelectMenu from "@/components/SelectMenu";
import SidePanel from "@/components/SidePanel";
import COLORS from "@/styles/colors";
import {
  atlasFieldBox,
  AtlasPrimaryButton,
  AtlasQuietButton,
  AtlasTextButton,
} from "@/styles/controls";
import { INVITE_MESSAGE_LIMIT, MAX_INVITES, parseInviteEmails } from "./view";

type Access = "member" | "admin";

const ACCESS_OPTIONS = [
  { value: "member", label: "Member" },
  { value: "admin", label: "Admin" },
];

type InvitePanelProps = {
  busy: boolean;
  notice: string | null;
  // The admin tried to leave with addresses or a message typed.
  leaving: boolean;
  onLeave: (proceed: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
  onSend: (
    input: { emails: string[]; access: Access; message: string },
    onSent: (outcome: Extract<InviteOutcome, { ok: true }>) => void,
  ) => void;
};

export default function InvitePanel({
  busy,
  notice,
  leaving,
  onLeave,
  onDirtyChange,
  onClose,
  onSend,
}: InvitePanelProps) {
  const [emails, setEmails] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState<string[]>([]);
  const [access, setAccess] = useState<Access>("member");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState<{ email: string; reason: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const ids = useId();
  const dirty = emails.length > 0 || Boolean(text.trim() || message.trim());

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  useEffect(() => {
    if (leaving) keepRef.current?.focus();
  }, [leaving]);

  // Turns what's typed into chips; anything that isn't an email stays typed.
  const commit = (value = text) => {
    const parsed = parseInviteEmails(value);
    const next = [...emails];
    parsed.emails.forEach(email => {
      if (!next.includes(email)) next.push(email);
    });
    // All kept, even past the limit, so the error shows instead of addresses
    // quietly disappearing.
    setEmails(next);
    setInvalid(parsed.invalid);
    setText(parsed.invalid.join(", "));
    return next;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === "," || event.key === " ") {
      if (!text.trim()) return;
      event.preventDefault();
      commit();
    } else if (event.key === "Backspace" && !text && emails.length) {
      setEmails(emails.slice(0, -1));
    }
  };

  // Counts what's typed but not yet a chip, so the button matches what Send
  // will do.
  const pending = [
    ...emails,
    ...parseInviteEmails(text).emails.filter(email => !emails.includes(email)),
  ];
  const count = pending.length;

  const send = () => {
    if (busy) return;
    const all = commit();
    if (!all.length || all.length > MAX_INVITES) return;

    // The page closes the panel when everything went out.
    onSend({ emails: all, access, message }, outcome => {
      setFailed(outcome.failed);
      // Keep only what didn't go out, so it can be fixed and sent again.
      setEmails(outcome.failed.map(item => item.email));
    });
  };

  return (
    <SidePanel
      footer={
        leaving ? (
          <>
            <Question>Discard this invite?</Question>
            <AtlasTextButton onClick={() => onLeave(true)} type="button">
              Discard
            </AtlasTextButton>
            <AtlasQuietButton
              ref={keepRef}
              onClick={() => onLeave(false)}
              type="button"
            >
              Keep editing
            </AtlasQuietButton>
          </>
        ) : (
          <>
            <Spacer />
            <AtlasQuietButton onClick={onClose} type="button">
              Cancel
            </AtlasQuietButton>
            <AtlasPrimaryButton
              aria-disabled={busy}
              disabled={count === 0 || count > MAX_INVITES}
              onClick={send}
              type="button"
            >
              {count > 1 ? `Send ${count} invites` : "Send invite"}
            </AtlasPrimaryButton>
          </>
        )
      }
      label="Invite by email"
      onClose={onClose}
      title="Invite by email"
    >
      <Fields>
        <Field>
          <Label htmlFor={`${ids}-emails`}>
            Email addresses <Hint>Separate with commas</Hint>
          </Label>
          <EmailBox onClick={() => inputRef.current?.focus()}>
            {emails.map(email => (
              <Chip key={email}>
                {email}
                <ChipRemove
                  aria-label={`Remove ${email}`}
                  onClick={event => {
                    event.stopPropagation();
                    setEmails(emails.filter(item => item !== email));
                  }}
                  type="button"
                >
                  <Image src={ChipRemoveIcon} alt="" width={14} height={14} />
                </ChipRemove>
              </Chip>
            ))}
            <EmailInput
              ref={inputRef}
              aria-describedby={invalid.length ? `${ids}-invalid` : undefined}
              aria-invalid={invalid.length > 0 || undefined}
              autoComplete="off"
              id={`${ids}-emails`}
              onBlur={() => text.trim() && commit()}
              onChange={event => setText(event.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={event => {
                event.preventDefault();
                commit(`${text} ${event.clipboardData.getData("text")}`);
              }}
              placeholder={emails.length ? "Add more emails" : "name@org.com"}
              type="text"
              value={text}
            />
          </EmailBox>
          {invalid.length > 0 && (
            <ErrorText id={`${ids}-invalid`}>
              {invalid.length === 1
                ? `${invalid[0]} isn’t a valid email address.`
                : `${invalid.join(", ")} aren’t valid email addresses.`}
            </ErrorText>
          )}
          {count > MAX_INVITES && (
            <ErrorText>You can invite up to {MAX_INVITES} at a time.</ErrorText>
          )}
        </Field>
        <Field>
          <Label as="span" id={`${ids}-access`}>
            Access
          </Label>
          <AccessField>
            <SelectMenu
              aria-labelledby={`${ids}-access`}
              id={`${ids}-access-select`}
              onChange={value => setAccess(value as Access)}
              options={ACCESS_OPTIONS}
              value={access}
              variant="atlas-field"
            />
          </AccessField>
        </Field>
        <Help>
          Members can read and edit the library. Admins can also manage people
          and sources.
        </Help>
        <Field>
          <Label htmlFor={`${ids}-message`}>
            Message <Hint>Optional</Hint>
          </Label>
          <Message
            id={`${ids}-message`}
            maxLength={INVITE_MESSAGE_LIMIT}
            onChange={event => setMessage(event.target.value)}
            placeholder="Add a note to the invite"
            rows={3}
            value={message}
          />
        </Field>
        {failed.length > 0 && (
          <Failures role="alert">
            <strong>
              {failed.length === 1
                ? "This invite wasn’t sent:"
                : `${failed.length} invites weren’t sent:`}
            </strong>
            <ul>
              {failed.map(item => (
                <li key={item.email}>
                  {item.email}: {item.reason}
                </li>
              ))}
            </ul>
          </Failures>
        )}
        {notice && <ErrorBox role="alert">{notice}</ErrorBox>}
      </Fields>
    </SidePanel>
  );
}

const Fields = styled.div`
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding-top: 2px;
`;

const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const Label = styled.label`
  color: ${COLORS.atlasInk};
  font-size: 13px;
  font-weight: 500;
`;

const Hint = styled.span`
  margin-left: 6px;
  color: ${COLORS.atlasTertiary};
  font-size: 12.5px;
  font-weight: 400;
`;

const EmailBox = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px;
  border: 1px solid ${COLORS.atlasBorderInput};
  border-radius: 10px;
  background: ${COLORS.surface};
  cursor: text;

  &:hover {
    border-color: ${COLORS.atlasTertiary};
  }

  &:focus-within {
    border-color: ${COLORS.atlasFocus};
    box-shadow: 0 0 0 0.5px ${COLORS.atlasFocus};
  }
`;

const Chip = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px 3px 8px;
  border-radius: 999px;
  background: ${COLORS.atlasNeutral};
  color: ${COLORS.atlasInk};
  font-size: 13px;
  overflow-wrap: anywhere;
`;

const ChipRemove = styled.button`
  display: inline-flex;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: none;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid ${COLORS.atlasAccent};
  }
`;

const EmailInput = styled.input`
  flex: 1 0 140px;
  min-width: 0;
  padding: 3px 2px;
  border: 0;
  background: none;
  color: ${COLORS.atlasInk};
  font: inherit;
  font-size: 13px;
  outline: none;

  &::placeholder {
    color: ${COLORS.atlasTertiary};
  }
`;

// Taller form fields than the panel's inline ones (Figma).
const AccessField = styled.div`
  > button {
    padding: 9px 12px;
    border-radius: 10px;
  }
`;

const Message = styled.textarea`
  ${atlasFieldBox}
  min-height: 70px;
  padding: 10px 12px;
  border-radius: 10px;
  resize: vertical;

  &::placeholder {
    color: ${COLORS.atlasTertiary};
  }
`;

const Help = styled.p`
  color: ${COLORS.atlasSecondary};
  font-size: 12.5px;
  line-height: 18px;
`;

const ErrorText = styled.p`
  color: ${COLORS.atlasDangerText};
  font-size: 12.5px;
`;

const Failures = styled.div`
  padding: 10px 12px;
  border-radius: 10px;
  background: ${COLORS.tagRedTint};
  color: ${COLORS.tagRedText};
  font-size: 13px;

  strong {
    font-weight: 500;
  }

  ul {
    margin-top: 4px;
    padding-left: 18px;
  }
`;

const ErrorBox = styled(Failures).attrs({ as: "p" })``;

const Question = styled.p`
  flex: 1;
  color: ${COLORS.atlasInk};
  font-size: 13.5px;
  font-weight: 500;
`;

const Spacer = styled.span`
  flex: 1;
`;
