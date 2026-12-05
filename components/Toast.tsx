"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import styled, { css } from "styled-components";
import CheckSuccessIcon from "@/assets/icons/atlas/check-success.svg";
import COLORS from "@/styles/colors";

type ToastAction = { label: string; onClick: () => void };
type ToastState = { id: number; message: string; action?: ToastAction };

const TOAST_MS = 4000;
// Long enough to read the message and reach Undo.
const ACTION_TOAST_MS = 8000;

export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  // Paused while the pointer or keyboard focus is on the toast.
  const [held, setHeld] = useState(false);

  const showToast = useCallback((message: string, action?: ToastAction) => {
    setToast(current => ({ id: (current?.id ?? 0) + 1, message, action }));
  }, []);

  const hideToast = useCallback(() => {
    setToast(null);
    setHeld(false);
  }, []);

  useEffect(() => {
    if (!toast || held) return;

    const timer = setTimeout(
      () => setToast(null),
      toast.action ? ACTION_TOAST_MS : TOAST_MS,
    );
    return () => clearTimeout(timer);
  }, [toast, held]);

  return { toast, showToast, hideToast, holdToast: setHeld };
}

type ToastProps = {
  toast: ToastState | null;
  // "atlas" is the 2.0 look: white, with a check and an optional action.
  variant?: "dark" | "atlas";
  onHold?: (held: boolean) => void;
};

// The live region stays mounted so screen readers announce each new message.
export default function Toast({ toast, variant = "dark", onHold }: ToastProps) {
  const isAtlas = variant === "atlas";

  return (
    <Region role="status" aria-live="polite">
      {toast && (
        <Message
          key={toast.id}
          $atlas={isAtlas}
          $interactive={Boolean(toast.action)}
          onBlur={() => onHold?.(false)}
          onFocus={() => onHold?.(true)}
          onMouseEnter={() => onHold?.(true)}
          onMouseLeave={() => onHold?.(false)}
        >
          {isAtlas && (
            <Image src={CheckSuccessIcon} alt="" width={16} height={16} />
          )}
          <span>{toast.message}</span>
          {toast.action && (
            <Action
              type="button"
              $atlas={isAtlas}
              onClick={toast.action.onClick}
            >
              {toast.action.label}
            </Action>
          )}
        </Message>
      )}
    </Region>
  );
}

const Region = styled.div`
  position: fixed;
  bottom: 46px;
  left: 50%;
  z-index: 10;
  transform: translateX(-50%);
  pointer-events: none;
`;

const Message = styled.p<{ $atlas: boolean; $interactive: boolean }>`
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 14px 20px;
  border-radius: 12px;
  background: ${COLORS.inkText};
  color: ${COLORS.surface};
  -webkit-font-smoothing: antialiased;
  font-size: 14px;
  line-height: 20px;
  /* Only a toast with an action catches the pointer (to hold it open). */
  pointer-events: ${({ $interactive }) => ($interactive ? "auto" : "none")};
  /* Wraps on narrow screens so the action stays reachable. */
  width: max-content;
  max-width: calc(100vw - 32px);

  img {
    flex-shrink: 0;
  }

  ${({ $atlas }) =>
    $atlas &&
    css`
      padding: 8px 14px;
      border: 1px solid ${COLORS.atlasBorder};
      border-radius: 10px;
      background: ${COLORS.surface};
      box-shadow:
        0 1px 1.5px rgba(0, 0, 0, 0.04),
        0 8px 12px rgba(0, 0, 0, 0.08);
      color: ${COLORS.atlasInk};
      -webkit-font-smoothing: auto;
      font-weight: 500;
    `}
`;

const Action = styled.button<{ $atlas: boolean }>`
  padding: 0;
  border: 0;
  background: none;
  color: ${({ $atlas }) => ($atlas ? COLORS.atlasPrimaryText : COLORS.surface)};
  font: inherit;
  font-weight: 500;
  text-decoration: ${({ $atlas }) => ($atlas ? "none" : "underline")};
  flex-shrink: 0;
  cursor: pointer;
  pointer-events: auto;

  &:focus-visible {
    outline: 2px solid ${COLORS.atlasAccent};
    outline-offset: 2px;
  }
`;
