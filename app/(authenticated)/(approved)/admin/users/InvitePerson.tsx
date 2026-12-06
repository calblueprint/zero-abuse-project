import Image from "next/image";
import styled from "styled-components";
import PlusIcon from "@/assets/icons/atlas/plus.svg";
import { AtlasPrimaryButton } from "@/styles/controls";

export default function InvitePerson({ onClick }: { onClick: () => void }) {
  return (
    <Button onClick={onClick} type="button">
      <Image src={PlusIcon} alt="" width={14} height={14} />
      Invite by email
    </Button>
  );
}

const Button = styled(AtlasPrimaryButton)`
  line-height: 20px;
`;
