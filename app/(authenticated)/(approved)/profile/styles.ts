import styled, { css } from "styled-components";
import COLORS from "@/styles/colors";
import { SoftButton, TextButton } from "@/styles/controls";

export const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  padding: 18px 20px;
  border: 1px solid var(--profile-line, ${COLORS.borderDefault});
  border-radius: 16px;
`;
export const SectionHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
`;
export const SectionTitle = styled.h2`
  color: var(--profile-text, ${COLORS.inkText});
  font-size: 15px;
  font-weight: 500;
  line-height: 21px;
`;
export const InfoList = styled.dl`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;
export const InfoRow = styled.div`
  display: flex;
  align-items: baseline;
  min-width: 0;
  @media (max-width: 600px) {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
`;
export const InfoLabel = styled.dt`
  flex-shrink: 0;
  width: 130px;
  color: var(--profile-muted, ${COLORS.mutedText});
  font-size: 13.5px;
  line-height: 18px;
  @media (min-width: 901px) and (max-width: 1100px) {
    width: 100px;
  }
`;
export const InfoValue = styled.dd`
  flex: 1;
  min-width: 0;
  margin: 0;
  color: var(--profile-text, ${COLORS.inkText});
  font-size: 13.5px;
  line-height: 18px;
  overflow-wrap: anywhere;
`;
export const fieldBox = css<{ $invalid?: boolean }>`
  width: 100%;
  min-height: 34px;
  padding: 7px 10px;
  border: 1px solid
    ${({ $invalid }) => ($invalid ? COLORS.error : "var(--profile-input-line, #d4d4d8)")};
  border-radius: 8px;
  background: var(--profile-surface, ${COLORS.surface});
  color: var(--profile-text, ${COLORS.inkText});
  font: inherit;
  font-size: 13.5px;
  line-height: 18px;
  &::placeholder {
    color: var(--profile-muted, ${COLORS.mutedText});
    opacity: 1;
  }
  &:focus-visible {
    outline: 2px solid
      ${({ $invalid }) => ($invalid ? COLORS.error : "#2f66d6")};
    outline-offset: 1px;
  }
`;
export const FieldInput = styled.input<{ $invalid?: boolean }>`
  ${fieldBox}
`;
export const Hint = styled.p`
  color: var(--profile-muted, ${COLORS.secondaryText});
  font-size: 13px;
  line-height: 18px;
`;
export const ErrorText = styled.p`
  color: var(--profile-error, ${COLORS.error});
  font-size: 12px;
  line-height: 18px;
`;
export const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;
export const QuietButton = styled(TextButton)`
  height: auto;
  padding: 4px 0;
  color: var(--profile-secondary, ${COLORS.inkText});
  font-size: 13.5px;
  border-radius: 8px;
  &:hover:not(:disabled) {
    background: var(--profile-track, ${COLORS.tintSoft});
  }
`;
export const SaveButton = styled(SoftButton)`
  padding: 4px 10px;
  border-radius: 8px;
  background: var(--profile-action, ${COLORS.softActionTint});
  color: var(--profile-action-text, ${COLORS.softActionText});
  font-size: 12.5px;
`;
export const SaveBar = styled.div`
  position: fixed;
  z-index: 5;
  bottom: 35px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 12px;
  width: min(452px, calc(100vw - 48px));
  padding: 10px 10px 10px 18px;
  border: 1px solid var(--profile-line);
  border-radius: 14px;
  background: var(--profile-surface);
  color: var(--profile-text);
  box-shadow:
    0 2px 3px rgba(0, 0, 0, 0.04),
    0 8px 24px rgba(0, 0, 0, 0.08);
  font-size: 13.5px;
  > span {
    flex: 1;
  }
  @media (max-width: 600px) {
    bottom: 16px;
    gap: 8px;
    padding-left: 12px;
  }
`;
