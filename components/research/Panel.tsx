"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useRef } from "react";
import Image from "next/image";
import styled from "styled-components";
import CloseIcon from "@/assets/icons/close.svg";
import COLORS from "@/styles/colors";

// The incident and source side panel (Figma 4.1, 4.2). It sits over the
// right of the page without a backdrop, so the list behind stays usable.
export default function Panel({
  title,
  top,
  actions,
  footer,
  onClose,
  children,
}: {
  // Accessible name, e.g. "Incident: NCMEC reports rise…".
  title: string;
  // Left side of the top row: the label and its counter, or Back.
  top: ReactNode;
  // Right side of the top row, before the close button.
  actions?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  // Escape closes it, unless a menu inside is open.
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (event.key === "Escape" && !target.closest(":popover-open")) {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <Aside
      ref={panelRef}
      aria-label={title}
      onKeyDown={handleKeyDown}
      role="dialog"
      tabIndex={-1}
    >
      <Top>
        <Start>{top}</Start>
        {actions}
        <CloseButton aria-label="Close" onClick={onClose} type="button">
          <Image src={CloseIcon} alt="" width={16} height={16} />
        </CloseButton>
      </Top>
      <Body>{children}</Body>
      {footer && <Footer>{footer}</Footer>}
    </Aside>
  );
}

const Aside = styled.aside`
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  width: min(540px, 100vw);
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

const Start = styled.div`
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 13px;
  font-weight: 500;
`;

const CloseButton = styled.button`
  display: inline-flex;
  padding: 6px;
  border: 0;
  border-radius: 999px;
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
  padding-top: 18px;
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
