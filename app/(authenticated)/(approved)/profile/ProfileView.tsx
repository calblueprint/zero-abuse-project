"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import { signOut } from "@/actions/auth/actions";
import EditDarkIcon from "@/assets/icons/profile/edit-dark.svg";
import EditIcon from "@/assets/icons/profile/edit.svg";
import { Card } from "@/components/AppShell";
import Toast, { useToast } from "@/components/Toast";
import { getInitials } from "@/lib/utils";
import AccessTab, { AccessTag } from "./AccessTab";
import AppearanceCard, { useProfileAppearance } from "./AppearanceCard";
import DetailsTab from "./DetailsTab";
import { QuietButton } from "./styles";

export type ProfileDetails = {
  firstName: string;
  lastName: string;
  email: string;
  pendingEmail: string | null;
  phone: string;
  organization: string;
  role: string;
};

type ProfileViewProps = {
  profile: ProfileDetails;
  isAdmin: boolean;
  approvedAt: string | null;
  approvedBy: string | null;
};

export default function ProfileView({
  profile,
  isAdmin,
  approvedAt,
  approvedBy,
}: ProfileViewProps) {
  const [editing, setEditing] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const { toast, showToast } = useToast();
  const appearance = useProfileAppearance();

  const finishEditing = () => {
    setEditing(false);
    editRef.current?.focus();
  };

  return (
    <ProfileCard data-appearance={appearance.resolved} aria-label="Profile">
      <Header>
        <Avatar aria-hidden="true">
          {getInitials(profile.firstName, profile.lastName)}
        </Avatar>
        <Identity>
          <NameRow>
            <Name>
              {profile.firstName} {profile.lastName}
            </Name>
            <AccessTag isAdmin={isAdmin} />
          </NameRow>
          <Email>{profile.email}</Email>
        </Identity>
        <EditButton
          ref={editRef}
          type="button"
          aria-pressed={editing}
          onClick={() => setEditing(true)}
        >
          <Image
            src={appearance.resolved === "dark" ? EditDarkIcon : EditIcon}
            alt=""
            width={16}
            height={16}
          />
          Edit
        </EditButton>
      </Header>
      <Cards>
        <DetailsTab
          profile={profile}
          editing={editing}
          onFinishEditing={finishEditing}
          onNotice={showToast}
        />
        <AccessTab
          dark={appearance.resolved === "dark"}
          isAdmin={isAdmin}
          approvedAt={approvedAt}
          approvedBy={approvedBy}
        />
      </Cards>
      <AppearanceCard appearance={appearance} />
      <Footer>
        <form action={signOut}>
          <QuietButton type="submit">Sign out</QuietButton>
        </form>
      </Footer>
      <Toast toast={toast} />
    </ProfileCard>
  );
}

const ProfileCard = styled(Card)`
  --profile-surface: #fff;
  --profile-text: #18181b;
  --profile-muted: #71717a;
  --profile-error: #a12e2f;
  --profile-secondary: #3f3f46;
  --profile-line: #e7e7ea;
  --profile-track: #f4f4f5;
  --profile-input-line: #d4d4d8;
  --profile-avatar: #e9d5ff;
  --profile-avatar-text: #3f3f46;
  --profile-tag: #d3e5ef;
  --profile-tag-text: #183347;
  --profile-action: #e7eefc;
  --profile-action-text: #1c4ab8;
  color-scheme: light;
  gap: 20px;
  padding: 72px 60px 100px;
  background: var(--profile-surface);
  color: var(--profile-text);
  font-family: var(--font-profile), sans-serif;

  &[data-appearance="dark"] {
    --profile-surface: #161618;
    --profile-text: #e7e7e9;
    --profile-muted: #a2a2a4;
    --profile-error: #fca5a5;
    --profile-secondary: #c8c8ca;
    --profile-line: #313133;
    --profile-track: #1e1e20;
    --profile-input-line: #52525b;
    --profile-avatar: #321c4a;
    --profile-avatar-text: #c8c8ca;
    --profile-tag: #28456c;
    --profile-tag-text: #d3e5ef;
    --profile-action: #1f2b4a;
    --profile-action-text: #8cb0ff;
    color-scheme: dark;
  }

  @media (max-width: 1000px) {
    padding: 40px 28px 100px;
  }
  @media (max-width: 600px) {
    padding: 28px 20px 110px;
  }
`;

const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 12px;

  @media (max-width: 600px) {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr);
    align-items: start;
    gap: 12px;
    > button {
      grid-column: 2;
      justify-self: start;
    }
  }
`;
const Avatar = styled.div`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: var(--profile-avatar);
  color: var(--profile-avatar-text);
  font-size: 22px;
  font-weight: 600;
  @media (max-width: 600px) {
    width: 48px;
    height: 48px;
    font-size: 18px;
  }
`;
const Identity = styled.div`
  flex: 1;
  min-width: 0;
`;
const NameRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
`;
const Name = styled.h1`
  font-size: 30px;
  line-height: 1.3;
  font-weight: 500;
  overflow-wrap: anywhere;
  @media (max-width: 600px) {
    font-size: 23px;
  }
`;
const Email = styled.p`
  margin-top: 4px;
  color: var(--profile-muted);
  font-size: 14px;
  overflow-wrap: anywhere;
`;
const EditButton = styled(QuietButton)`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 8px;
  font-size: 12.5px;
  &[aria-pressed="true"] {
    background: var(--profile-track);
  }
  img {
    flex-shrink: 0;
  }
`;
const Cards = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
  align-items: stretch;
  @media (max-width: 900px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;
const Footer = styled.footer`
  padding-top: 8px;
`;
