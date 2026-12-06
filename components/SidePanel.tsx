"use client";

import type { MouseEvent, ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import Image from "next/image";
import styled from "styled-components";
import CloseIcon from "@/assets/icons/close.svg";

type SidePanelProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  width?: number;
  headerActions?: ReactNode;
  children: ReactNode;
};

/** A native dialog keeps focus inside the panel and restores it on close. */
export default function SidePanel({
  open,
  onClose,
  title,
  width = 460,
  headerActions,
  children,
}: SidePanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const isOnBackdrop = (event: MouseEvent<HTMLDialogElement>) =>
    event.target === event.currentTarget &&
    (event.clientX < event.currentTarget.getBoundingClientRect().left ||
      event.clientY < event.currentTarget.getBoundingClientRect().top ||
      event.clientY > event.currentTarget.getBoundingClientRect().bottom);

  return (
    <Panel
      ref={dialogRef}
      $width={width}
      aria-labelledby={titleId}
      onClose={onClose}
      onMouseDown={event => {
        pressedBackdrop.current =
          isOnBackdrop(event) &&
          !event.currentTarget.querySelector(":popover-open");
      }}
      onClick={event => {
        if (pressedBackdrop.current && isOnBackdrop(event)) onClose();
        pressedBackdrop.current = false;
      }}
    >
      <Header>
        <Title id={titleId}>{title}</Title>
        <HeaderActions>{headerActions}</HeaderActions>
        <CloseButton type="button" aria-label="Close panel" onClick={onClose}>
          <Image src={CloseIcon} alt="" width={16} height={16} />
        </CloseButton>
      </Header>
      {open && children}
    </Panel>
  );
}

const Panel = styled.dialog<{ $width: number }>`
  position: fixed;
  inset: 0 0 0 auto;
  width: min(${({ $width }) => $width}px, 100vw);
  max-width: none;
  height: 100dvh;
  max-height: none;
  margin: 0;
  padding: 16px 24px 24px 32px;
  border: 0;
  border-left: 1px solid #e4e4e7;
  background: #fff;
  color: #18181b;
  box-shadow:
    -1px 0 2px rgba(0, 0, 0, 0.03),
    -8px 0 16px rgba(0, 0, 0, 0.06);

  &[open] {
    display: flex;
    flex-direction: column;
  }

  &::backdrop {
    background: transparent;
  }
`;

const Header = styled.div`
  display: flex;
  flex: 0 0 28px;
  align-items: center;
  justify-content: space-between;
`;

const Title = styled.h2`
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  line-height: 17px;
`;

const HeaderActions = styled.div`
  display: flex;
  flex: 1;
  justify-content: flex-end;
  padding-right: 6px;
`;

const CloseButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 6px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;

  &:hover {
    background: #f4f4f5;
  }
`;
