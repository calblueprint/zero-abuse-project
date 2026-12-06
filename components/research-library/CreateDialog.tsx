"use client";

import type { FormEvent, MouseEvent, ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import Image from "next/image";
import styled from "styled-components";
import CloseIcon from "@/assets/icons/research-library/create/close.svg";
import COLORS from "@/styles/colors";

/**
 * The redesign's dialog (Figma 3.4): a native modal <dialog>, so focus
 * trapping, Escape and focus return come from the browser. The shared
 * components/Modal has the older styling (padding, title, no footer bar).
 */
export default function CreateDialog({
  open,
  onClose,
  onSubmit,
  title,
  description,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: () => void;
  title: string;
  description: string;
  /** Left side of the footer bar; the actions go on the right. */
  footer: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Start in the field marked data-autofocus rather than the close button.
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Close on a click on the backdrop (outside the dialog's box).
  const onClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const outside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (outside) onClose();
  };

  return (
    <Dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={onClose}
      onClick={onClick}
    >
      <Form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Header>
          <TitleBlock>
            <Title id={titleId}>{title}</Title>
            <Description id={descriptionId}>{description}</Description>
          </TitleBlock>
          <CloseButton type="button" aria-label="Close" onClick={onClose}>
            <Image src={CloseIcon} alt="" width={16} height={16} />
          </CloseButton>
        </Header>
        {/* Rendered only while open, so the form starts fresh each time. */}
        <Body>{open && children}</Body>
        <Footer>{footer}</Footer>
      </Form>
    </Dialog>
  );
}

export const FooterActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

export const CancelButton = styled.button`
  height: 42px;
  padding: 0 16px;
  border: none;
  background: none;
  color: ${COLORS.rdTextBody};
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  cursor: pointer;
`;

export const SubmitButton = styled.button`
  padding: 4px 10px;
  border: none;
  border-radius: 8px;
  background: ${COLORS.rdActionTint};
  color: ${COLORS.rdActionText};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 20px;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

export const FieldLabel = styled.label`
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
`;

export const LabelHint = styled.span`
  margin-left: 6px;
  color: ${COLORS.rdTextMuted};
  font-weight: 400;
`;

const fieldStyles = `
  width: 100%;
  padding: 0 14px;
  border: 1px solid ${COLORS.rdBorderStrong};
  border-radius: 8px;
  background: ${COLORS.surface};
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  line-height: 20px;
  outline: none;

  &::placeholder {
    color: ${COLORS.rdTextMuted};
  }

  &:focus {
    border-color: ${COLORS.rdFocusBorder};
    box-shadow: 0 0 0 3px rgba(29, 91, 216, 0.14);
  }
`;

export const TextInput = styled.input`
  ${fieldStyles}
  height: 40px;
`;

export const TextArea = styled.textarea`
  ${fieldStyles}
  height: 96px;
  padding-top: 12px;
  padding-bottom: 12px;
  resize: vertical;
`;

const Dialog = styled.dialog`
  width: min(680px, calc(100% - 32px));
  max-width: none;
  max-height: calc(100% - 32px);
  margin: auto;
  padding: 0;
  overflow: hidden;
  border: 1px solid ${COLORS.rdBorder};
  border-radius: 20px;
  background: ${COLORS.surface};
  color: ${COLORS.rdTextInk};
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.05),
    0 16px 48px rgba(0, 0, 0, 0.14);
  font: inherit;

  &::backdrop {
    background: rgba(23, 23, 28, 0.28);
  }
`;

const Form = styled.form`
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 34px);
`;

const Header = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 24px 24px 12px 28px;
`;

const TitleBlock = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

const Title = styled.h2`
  margin: 0;
  color: ${COLORS.rdTextInk};
  font-size: 18px;
  font-weight: 600;
  line-height: 26px;
  letter-spacing: -0.2px;
`;

const Description = styled.p`
  margin: 0;
  color: ${COLORS.rdTextSecondary};
  font-size: 14px;
  line-height: 20px;
`;

const CloseButton = styled.button`
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: none;
  border-radius: 16px;
  background: ${COLORS.rdTintNeutral};
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdBorder};
  }
`;

const Body = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 20px;
  min-height: 0;
  padding: 8px 28px 24px;
  overflow-y: auto;
`;

const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 28px;
  border-top: 1px solid ${COLORS.rdCardDivider};
`;
