"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useRef } from "react";
import Image from "next/image";
import styled from "styled-components";
import CloseIcon from "@/assets/icons/atlas/close.svg";
import COLORS from "@/styles/colors";

type SidePanelProps = {
  // Small label at the top, e.g. "Person".
  label: string;
  // Accessible name for the whole panel, e.g. "Person: Jordan Ellis".
  title: string;
  // Buttons beside the close button, e.g. Edit.
  actions?: ReactNode;
  // Destructive action on the left, main action on the right.
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
};

/**
 * The Atlas 2.0 side panel: opens over the right of the page without a
 * backdrop, so the list behind it stays usable. Escape closes it unless a
 * menu inside it is open.
 */
export default function SidePanel({
  label,
  title,
  actions,
  footer,
  onClose,
  children,
}: SidePanelProps) {
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;

    if (event.key === "Escape" && !target.closest(":popover-open")) {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <Panel
      ref={panelRef}
      aria-label={title}
      onKeyDown={handleKeyDown}
      role="dialog"
      tabIndex={-1}
    >
      <Top>
        <Label>{label}</Label>
        {actions}
        <CloseButton aria-label="Close" onClick={onClose} type="button">
          <Image src={CloseIcon} alt="" width={16} height={16} />
        </CloseButton>
      </Top>
      <Body>{children}</Body>
      {footer && <Footer>{footer}</Footer>}
    </Panel>
  );
}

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
  border-left: 1px solid ${COLORS.atlasBorder};
  background: ${COLORS.surface};
  box-shadow:
    -1px 0 2px rgba(0, 0, 0, 0.03),
    -8px 0 16px rgba(0, 0, 0, 0.06);
  color: ${COLORS.atlasInk};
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
    background: ${COLORS.atlasNeutral};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.atlasAccent};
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
