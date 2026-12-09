import styled from "styled-components";
import { AtlasPrimaryButton } from "@/styles/controls";

export default function InvitePerson({ onClick }: { onClick: () => void }) {
  return (
    <Button onClick={onClick} type="button">
      <span aria-hidden="true">+</span>
      Invite by email
    </Button>
  );
}

const Button = styled(AtlasPrimaryButton)`
  line-height: 20px;

  > span {
    font-size: 16px;
  }
`;
