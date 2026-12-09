"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import styled, { css } from "styled-components";
import CheckSuccessIcon from "@/assets/icons/check-success.svg";
import COLORS from "@/styles/colors";
import { AtlasPrimaryButton } from "@/styles/controls";

type ToastAction = { label: string; onClick: () => void; primary?: boolean };
type ToastTone = "success" | "info" | "error";
type ToastState = {
  id: number;
  message: string;
  action?: ToastAction;
  tone: ToastTone;
};

const TOAST_MS = 4000;
const ACTION_TOAST_MS = 8000;

export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  // Paused while the pointer or keyboard focus is on the toast.
  const [held, setHeld] = useState(false);

  const showToast = useCallback(
    (message: string, action?: ToastAction, tone: ToastTone = "success") => {
      setHeld(false);
      setToast(current => ({
        id: (current?.id ?? 0) + 1,
        message,
        action,
        tone,
      }));
    },
    [],
  );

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
  variant?: "dark" | "atlas";
  placement?: "bottom-center" | "bottom-right";
  onHold?: (held: boolean) => void;
};

// The live region stays mounted so screen readers announce each new message.
export default function Toast({
  toast,
  variant = "dark",
  placement = "bottom-center",
  onHold,
}: ToastProps) {
  const isAtlas = variant === "atlas";

  return (
    <Region $placement={placement} role="status" aria-live="polite">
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
          {isAtlas && toast.tone === "success" && (
            <Image src={CheckSuccessIcon} alt="" width={16} height={16} />
          )}
          <span>{toast.message}</span>
          {toast.action &&
            (toast.action.primary ? (
              <PrimaryAction type="button" onClick={toast.action.onClick}>
                {toast.action.label}
              </PrimaryAction>
            ) : (
              <Action
                type="button"
                $atlas={isAtlas}
                onClick={toast.action.onClick}
              >
                {toast.action.label}
              </Action>
            ))}
        </Message>
      )}
    </Region>
  );
}

const Region = styled.div<{ $placement: NonNullable<ToastProps["placement"]> }>`
  position: fixed;
  z-index: 10;
  ${({ $placement }) =>
    $placement === "bottom-right"
      ? css`
          right: max(16px, env(safe-area-inset-right));
          bottom: max(16px, env(safe-area-inset-bottom));
        `
      : css`
          bottom: 46px;
          left: 50%;
          transform: translateX(-50%);
        `}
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
      border: 1px solid ${COLORS.rdBorder};
      border-radius: 10px;
      background: ${COLORS.surface};
      box-shadow:
        0 1px 1.5px rgba(0, 0, 0, 0.04),
        0 8px 12px rgba(0, 0, 0, 0.08);
      color: ${COLORS.rdTextInk};
      -webkit-font-smoothing: auto;
      font-weight: 500;
    `}
`;

const PrimaryAction = styled(AtlasPrimaryButton)`
  flex-shrink: 0;
  pointer-events: auto;
  background: ${COLORS.rdAccent};
  color: ${COLORS.surface};

  &:hover:not(:disabled) {
    background: ${COLORS.rdActionText};
  }
`;

const Action = styled.button<{ $atlas: boolean }>`
  padding: 0;
  border: 0;
  background: none;
  color: ${({ $atlas }) => ($atlas ? COLORS.rdActionText : COLORS.surface)};
  font: inherit;
  font-weight: 500;
  text-decoration: ${({ $atlas }) => ($atlas ? "none" : "underline")};
  flex-shrink: 0;
  cursor: pointer;
  pointer-events: auto;

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;
