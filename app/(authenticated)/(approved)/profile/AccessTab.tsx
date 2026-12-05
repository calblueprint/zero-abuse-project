"use client";

import Image from "next/image";
import styled from "styled-components";
import CheckDarkIcon from "@/assets/icons/profile/check-dark.svg";
import CheckIcon from "@/assets/icons/profile/check.svg";
import LocalDate from "@/components/LocalDate";
import { getCapabilities } from "@/lib/auth/capabilities";
import { Tag } from "@/styles/controls";
import {
  InfoLabel,
  InfoList,
  InfoRow,
  InfoValue,
  Section,
  SectionTitle,
} from "./styles";

type AccessTabProps = {
  dark: boolean;
  isAdmin: boolean;
  approvedAt: string | null;
  approvedBy: string | null;
};

export function AccessTag({ isAdmin }: { isAdmin: boolean }) {
  return (
    <ProfileTag $tint="var(--profile-tag)" $text="var(--profile-tag-text)">
      {isAdmin ? "Admin" : "Member"}
    </ProfileTag>
  );
}

export default function AccessTab({
  dark,
  isAdmin,
  approvedAt,
  approvedBy,
}: AccessTabProps) {
  // Group the existing admin capabilities into the three rows in the design.
  const capabilities = isAdmin
    ? [
        getCapabilities(true)[0],
        "Create and review intelligence items and patterns",
        "Manage people, access requests and sources",
      ]
    : getCapabilities(false);
  return (
    <Section>
      <SectionTitle>Access</SectionTitle>
      <InfoList>
        <InfoRow>
          <InfoLabel>Level</InfoLabel>
          <InfoValue>
            <AccessTag isAdmin={isAdmin} />
          </InfoValue>
        </InfoRow>
        <InfoRow>
          <InfoLabel>Approved</InfoLabel>
          <InfoValue>
            {approvedAt ? (
              <LocalDate
                value={approvedAt}
                locale="en-GB"
                options={{ day: "numeric", month: "short", year: "numeric" }}
              />
            ) : (
              "—"
            )}
            {approvedBy && <> by {approvedBy}</>}
          </InfoValue>
        </InfoRow>
      </InfoList>
      <Capabilities aria-label="What you can do">
        {capabilities.map(capability => (
          <Capability key={capability}>
            <Image
              src={dark ? CheckDarkIcon : CheckIcon}
              alt=""
              width={14}
              height={14}
            />
            {capability}
          </Capability>
        ))}
      </Capabilities>
    </Section>
  );
}

const ProfileTag = styled(Tag)`
  height: auto;
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 13px;
  font-weight: 400;
  line-height: 18px;
`;
const Capabilities = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 4px 0 0;
  list-style: none;
`;
const Capability = styled.li`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--profile-secondary);
  font-size: 13.5px;
  line-height: 19px;
  img {
    flex-shrink: 0;
    margin-top: 2px;
  }
`;
