"use client";

import type { ToastState } from "./useLibraryState";
import Image from "next/image";
import styled from "styled-components";
import CheckIcon from "@/assets/icons/research-library/groups/toast-check.svg";
import COLORS from "@/styles/colors";

/** Figma 3.3 toast: a check, the message and an optional Undo. */
export default function UndoToast({
  toast,
  onDismiss,
}: {
  toast: ToastState | null;
  onDismiss: () => void;
}) {
  // The live region stays mounted so screen readers announce each message.
  return (
    <Region role="status" aria-live="polite">
      {toast && (
        <Card key={toast.id} $error={toast.tone === "error"}>
          {toast.tone === "success" && (
            <Image src={CheckIcon} alt="" width={16} height={16} />
          )}
          <Message>{toast.message}</Message>
          {toast.undo && (
            <Undo
              type="button"
              onClick={() => {
                toast.undo?.();
                onDismiss();
              }}
            >
              Undo
            </Undo>
          )}
        </Card>
      )}
    </Region>
  );
}

const Region = styled.div`
  position: fixed;
  bottom: 32px;
  left: 50%;
  z-index: 10;
  transform: translateX(-50%);
`;

const Card = styled.div<{ $error: boolean }>`
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 8px 14px;
  border: 1px solid
    ${({ $error }) => ($error ? COLORS.rdDanger : COLORS.rdBorder)};
  border-radius: 10px;
  background: ${COLORS.surface};
  filter: drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.04))
    drop-shadow(0 8px 12px rgba(0, 0, 0, 0.08));
`;

const Message = styled.p`
  margin: 0;
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  line-height: normal;
  white-space: nowrap;
`;

const Undo = styled.button`
  padding: 0;
  border: none;
  background: none;
  color: ${COLORS.rdActionText};
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
`;
