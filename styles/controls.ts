import styled, { css } from "styled-components";
import COLORS from "@/styles/colors";

const buttonLayout = css`
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
`;

const buttonBase = css`
  ${buttonLayout}
  border: 1px solid transparent;
  border-radius: 13px;
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
`;

export const PrimaryButton = styled.button`
  ${buttonBase}
  padding: 9px 17px;
  background: ${COLORS.actionNavy};
  color: ${COLORS.surface};
  /* Light-on-dark text renders heavier than Figma without this. */
  -webkit-font-smoothing: antialiased;

  &:hover:not(:disabled) {
    background: ${COLORS.inkText};
  }
`;

export const SecondaryButton = styled.button<{ $compact?: boolean }>`
  ${buttonBase}
  height: ${({ $compact }) => ($compact ? "34px" : "auto")};
  padding: ${({ $compact }) => ($compact ? "0 15px" : "10px 18px")};
  border-color: ${COLORS.borderControl};
  background: ${COLORS.surface};
  color: ${COLORS.inkText};

  &:hover:not(:disabled) {
    background: ${COLORS.tintSoft};
  }
`;

export const SoftButton = styled.button`
  ${buttonBase}
  padding: 10px 18px;
  border-radius: 10px;
  background: ${COLORS.softActionTint};
  color: ${COLORS.softActionText};

  &:hover:not(:disabled) {
    filter: brightness(0.97);
  }
`;

export const TextButton = styled.button`
  ${buttonBase}
  height: 42px;
  padding: 0 16px;
  background: none;
  color: ${COLORS.inkText};

  &:hover:not(:disabled) {
    background: ${COLORS.tintSoft};
  }
`;

export const Tag = styled.span<{ $tint: string; $text: string }>`
  display: flex;
  width: fit-content;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 6px;
  background: ${({ $tint }) => $tint};
  color: ${({ $text }) => $text};
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  white-space: nowrap;
`;

const atlasButtonBase = css`
  ${buttonLayout}
  gap: 6px;
  padding: 4px 10px;
  border: 0;
  border-radius: 8px;
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 16px;
  white-space: nowrap;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  /* Busy: unavailable for now, but keeps focus (unlike disabled). */
  &[aria-disabled="true"] {
    cursor: progress;
    opacity: 0.5;
  }
`;

export const AtlasPrimaryButton = styled.button`
  ${atlasButtonBase}
  background: ${COLORS.rdActionTint};
  color: ${COLORS.rdActionText};

  &:hover:not(:disabled) {
    background: #dbe6fb;
  }
`;

export const AtlasQuietButton = styled.button`
  ${atlasButtonBase}
  background: ${COLORS.rdTintNeutral};
  color: ${COLORS.rdTextInk};

  &:hover:not(:disabled) {
    background: ${COLORS.rdBorder};
  }
`;

export const AtlasTextButton = styled.button`
  ${atlasButtonBase}
  padding: 4px 8px;
  background: none;
  color: ${COLORS.rdTextQuiet};

  &:hover:not(:disabled) {
    background: ${COLORS.rdTintNeutral};
  }
`;

export const AtlasDangerButton = styled.button`
  ${atlasButtonBase}
  background: ${COLORS.atlasDanger};
  color: #fff;
  font-weight: 600;

  &:hover:not(:disabled) {
    background: #c2412d;
  }
`;

export const atlasFieldBox = css`
  padding: 6px 10px;
  border: 1px solid ${COLORS.rdBorderStrong};
  border-radius: 8px;
  background: ${COLORS.surface};
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 13.5px;
  line-height: normal;

  &:hover {
    border-color: ${COLORS.rdTextFaint};
    background: ${COLORS.rdPanelRail};
  }

  &:focus,
  &:focus-visible {
    border-color: ${COLORS.atlasFocus};
    outline: none;
    box-shadow: 0 0 0 0.5px ${COLORS.atlasFocus};
    background: ${COLORS.surface};
  }
`;
