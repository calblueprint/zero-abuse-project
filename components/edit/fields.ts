import styled from "styled-components";
import COLORS from "@/styles/colors";
import { atlasFieldBox } from "@/styles/controls";

// Edit-mode inputs that keep the look of the text they replace (Figma 4.3).

export const TitleInput = styled.input`
  ${atlasFieldBox}
  width: 100%;
  padding: 6px 10px;
  border-radius: 10px;
  font-size: 30px;
  font-weight: 500;
  letter-spacing: -0.3px;

  &:focus,
  &:focus-visible {
    border-width: 1.5px;
    padding: 5.5px 9.5px;
  }
`;

export const TextArea = styled.textarea`
  ${atlasFieldBox}
  width: 100%;
  min-height: 96px;
  padding: 8px 10px;
  border-radius: 10px;
  color: #27272a;
  font-size: 15px;
  line-height: 24px;
  resize: vertical;
  field-sizing: content;
`;

// "What changed" keeps its label inside the box.
export const InlineField = styled.label`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  padding: 4px 10px;
  border: 1px solid ${COLORS.rdBorderStrong};
  border-radius: 8px;
  background: ${COLORS.surface};
  font-size: 13.5px;

  &:hover {
    border-color: ${COLORS.rdTextFaint};
    background: ${COLORS.rdPanelRail};
  }

  &:focus-within {
    border-color: ${COLORS.atlasFocus};
    background: ${COLORS.surface};
    box-shadow: 0 0 0 0.5px ${COLORS.atlasFocus};
  }

  strong {
    flex-shrink: 0;
    color: ${COLORS.rdTextInk};
    font-weight: 500;
  }

  input {
    flex: 1;
    min-width: 0;
    padding: 2px 0;
    border: 0;
    background: none;
    color: ${COLORS.rdTextSubtle};
    font: inherit;
    outline: none;
  }
`;

export const SmallInput = styled.input`
  ${atlasFieldBox}
  width: 100%;
  max-width: 220px;
  font-size: 14px;
`;
