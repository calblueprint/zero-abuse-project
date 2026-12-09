"use client";

import styled from "styled-components";
import COLORS from "@/styles/colors";
import {
  AtlasPrimaryButton,
  AtlasQuietButton,
  AtlasTextButton,
} from "@/styles/controls";

// The one save bar for edit mode (Figma 4.3): it holds Cancel and Save, and
// asks about unsaved changes in place of a popup.
export default function SaveBar({
  dirty,
  leaving,
  leaveMessage,
  saving,
  error,
  onCancel,
  onSave,
  onLeave,
}: {
  dirty: boolean;
  // Someone tried to leave with unsaved changes.
  leaving: boolean;
  leaveMessage: string;
  saving: boolean;
  error: string | null;
  // Cancel, or Discard once something changed.
  onCancel: () => void;
  onSave: () => void;
  // Answer to the leave question: true leaves, false keeps editing.
  onLeave: (proceed: boolean) => void;
}) {
  const save = (
    <AtlasPrimaryButton
      aria-disabled={saving || undefined}
      disabled={!dirty}
      onClick={() => !saving && onSave()}
      type="button"
    >
      {saving ? "Saving…" : "Save changes"}
    </AtlasPrimaryButton>
  );

  return (
    <Bar aria-label="Edit details" role="region">
      {leaving ? (
        <>
          <Text>
            <strong>Save your changes before leaving?</strong>
            <small>{leaveMessage}</small>
            {error && <ErrorText role="alert">{error}</ErrorText>}
          </Text>
          <DiscardButton onClick={() => onLeave(true)} type="button">
            Discard
          </DiscardButton>
          <AtlasQuietButton onClick={() => onLeave(false)} type="button">
            Keep editing
          </AtlasQuietButton>
          {save}
        </>
      ) : (
        <>
          <Text>
            <strong>{dirty ? "Unsaved changes" : "Editing details"}</strong>
            {error && <ErrorText role="alert">{error}</ErrorText>}
          </Text>
          <AtlasTextButton onClick={onCancel} type="button">
            {dirty ? "Discard" : "Cancel"}
          </AtlasTextButton>
          {save}
        </>
      )}
    </Bar>
  );
}

const Bar = styled.div`
  position: sticky;
  bottom: 24px;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 12px;
  align-self: center;
  width: min(560px, 100%);
  min-width: min(452px, 100%);
  margin-top: 32px;
  padding: 10px 10px 10px 18px;
  border: 1px solid ${COLORS.rdBorder};
  border-radius: 14px;
  background: ${COLORS.surface};
  box-shadow:
    0 1px 1.5px rgba(0, 0, 0, 0.04),
    0 8px 12px rgba(0, 0, 0, 0.08);

  @media (max-width: 600px) {
    flex-wrap: wrap;
    bottom: 12px;
  }
`;

const Text = styled.p`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 160px;
  color: ${COLORS.rdTextInk};
  font-size: 13.5px;

  strong {
    font-weight: 500;
  }

  small {
    color: ${COLORS.rdTextSubtle};
    font-size: 12.5px;
  }
`;

const ErrorText = styled.span`
  color: ${COLORS.atlasDangerText};
  font-size: 12.5px;
`;

// && wins over the base rules, which can load after it.
const DiscardButton = styled(AtlasTextButton)`
  && {
    color: ${COLORS.atlasDangerText};
  }
`;
