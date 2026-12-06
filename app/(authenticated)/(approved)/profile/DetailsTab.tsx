"use client";

import type { ProfileState } from "@/actions/profile/actions";
import type { ProfileDetails } from "./ProfileView";
import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import styled from "styled-components";
import { resendEmailChange } from "@/actions/profile/actions";
import Modal from "@/components/Modal";
import { SoftButton, TextButton } from "@/styles/controls";
import DetailsForm from "./DetailsForm";
import {
  Actions,
  Hint,
  InfoLabel,
  InfoList,
  InfoRow,
  InfoValue,
  Section,
  SectionTitle,
} from "./styles";

type DetailsTabProps = {
  profile: ProfileDetails;
  editing: boolean;
  onFinishEditing: () => void;
  onNotice: (message: string) => void;
};

export default function DetailsTab({
  profile,
  editing,
  onFinishEditing,
  onNotice,
}: DetailsTabProps) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [isResending, startResend] = useTransition();

  const resend = () =>
    startResend(async () => {
      let message: string;
      try {
        const { error } = await resendEmailChange();
        message = error ?? "We sent you new links.";
      } catch (error) {
        unstable_rethrow(error);
        message = "We couldn't resend the link. Try again.";
      }
      startResend(() => onNotice(message));
    });

  const handleSaved = (result: ProfileState) => {
    onFinishEditing();

    if (result.status === "email-change-sent" && result.pendingEmail) {
      setSentTo(result.pendingEmail);
    } else {
      onNotice("Profile saved.");
    }
  };

  const closeEmailDialog = () => {
    setSentTo(null);
  };

  const resendButton = (
    <TextButton type="button" onClick={resend} disabled={isResending}>
      {isResending ? "Sending…" : "Resend link"}
    </TextButton>
  );

  return (
    <Section>
      <SectionTitle>Details</SectionTitle>
      {editing ? (
        <DetailsForm
          profile={profile}
          onCancel={onFinishEditing}
          onSaved={handleSaved}
        />
      ) : (
        <InfoList>
          <InfoRow>
            <InfoLabel>Name</InfoLabel>
            <InfoValue>
              {profile.firstName} {profile.lastName}
            </InfoValue>
          </InfoRow>
          <InfoRow>
            <InfoLabel>Email</InfoLabel>
            <InfoValue>
              {profile.email}
              {profile.pendingEmail && (
                <>
                  <PendingNote>
                    Change to <strong>{profile.pendingEmail}</strong> is waiting
                    for confirmation. Open the links we emailed you to finish
                    it.
                  </PendingNote>
                  {resendButton}
                </>
              )}
            </InfoValue>
          </InfoRow>
          <InfoRow>
            <InfoLabel>Phone</InfoLabel>
            <InfoValue>{formatPhone(profile.phone)}</InfoValue>
          </InfoRow>
          <InfoRow>
            <InfoLabel>Organization</InfoLabel>
            <InfoValue>{profile.organization || "—"}</InfoValue>
          </InfoRow>
          <InfoRow>
            <InfoLabel>Role</InfoLabel>
            <InfoValue>{profile.role || "—"}</InfoValue>
          </InfoRow>
        </InfoList>
      )}
      <Modal
        open={Boolean(sentTo)}
        onClose={closeEmailDialog}
        title="Check your emails"
        description={
          <>
            We sent links to <EmailAddress>{sentTo}</EmailAddress> and{" "}
            <EmailAddress>{profile.email}</EmailAddress>. Your email changes
            after you open both.
          </>
        }
        width={480}
      >
        <Actions>
          {resendButton}
          <SoftButton type="button" onClick={closeEmailDialog} data-autofocus>
            Done
          </SoftButton>
        </Actions>
      </Modal>
    </Section>
  );
}

function formatPhone(value: string) {
  const digits = value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return /^\d{10}$/.test(digits)
    ? `+1 (${digits.slice(0, 3)}) ${digits.slice(3, 6)} ${digits.slice(6)}`
    : value || "—";
}

const PendingNote = styled(Hint)`
  margin-top: 4px;
`;

const EmailAddress = styled.b`
  overflow-wrap: anywhere;
`;
