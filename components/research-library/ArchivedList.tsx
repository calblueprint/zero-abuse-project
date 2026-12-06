"use client";

import type { LibraryRow } from "@/lib/research-library/rows";
import type { LibraryActions } from "./useLibraryState";
import { useState } from "react";
import styled from "styled-components";
import { formatShortDate } from "@/lib/research-library/rows";
import COLORS from "@/styles/colors";
import { rowRef } from "./useLibraryState";

/**
 * The Archived tab (Figma "archived"): archived patterns and incidents, for
 * everyone. Restore brings one back; "Delete forever" asks inline first.
 */
export default function ArchivedList({
  rows,
  actions,
  emptyMessage,
}: {
  rows: LibraryRow[];
  actions: LibraryActions;
  emptyMessage: string;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);

  return (
    <div>
      <Intro>
        Archived patterns and incidents stay here until you restore them or
        delete them forever.
      </Intro>
      {rows.length === 0 ? (
        <Empty>{emptyMessage}</Empty>
      ) : (
        rows.map(row => {
          const key = `${row.kind}:${row.id}`;
          const archivedOn = formatShortDate(row.archivedAt);
          return (
            <Row key={key}>
              <Text>
                <Title>{row.title}</Title>
                <Meta>
                  {row.kind === "pattern"
                    ? `Built from ${row.detail.primary}`
                    : `Single source · ${row.detail.primary}`}
                </Meta>
              </Text>
              {confirming === key ? (
                <Confirm role="alert">
                  <ConfirmText>Delete forever? It can’t be undone.</ConfirmText>
                  <QuietButton
                    type="button"
                    onClick={() => setConfirming(null)}
                  >
                    Cancel
                  </QuietButton>
                  <DangerButton
                    type="button"
                    autoFocus
                    onClick={() => {
                      setConfirming(null);
                      actions.deleteForever([rowRef(row)]);
                    }}
                  >
                    Delete forever
                  </DangerButton>
                </Confirm>
              ) : (
                <>
                  <Kind>{row.kind === "pattern" ? "Pattern" : "Incident"}</Kind>
                  <ArchivedOn>
                    {archivedOn ? `Archived ${archivedOn}` : "Archived"}
                  </ArchivedOn>
                  <ActionButton
                    type="button"
                    onClick={() => actions.restore([rowRef(row)])}
                  >
                    Restore
                  </ActionButton>
                  <ActionButton
                    type="button"
                    $danger
                    onClick={() => setConfirming(key)}
                  >
                    Delete forever
                  </ActionButton>
                </>
              )}
            </Row>
          );
        })
      )}
    </div>
  );
}

const Intro = styled.p`
  margin: 0;
  padding-bottom: 16px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13.5px;
  line-height: normal;
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px 16px 16px 20px;
  border-bottom: 1px solid ${COLORS.rdCardDivider};
`;

const Text = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

const ellipsis = `
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Title = styled.span`
  ${ellipsis}
  color: ${COLORS.rdTextInk};
  font-size: 14.5px;
  font-weight: 500;
  line-height: normal;
`;

const Meta = styled.span`
  ${ellipsis}
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
  line-height: normal;
`;

const Kind = styled.span`
  flex: none;
  width: 90px;
  color: ${COLORS.rdTextQuiet};
  font-size: 13.5px;
  line-height: normal;

  @media (max-width: 900px) {
    display: none;
  }
`;

const ArchivedOn = styled.span`
  flex: none;
  width: 110px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
  line-height: normal;

  @media (max-width: 900px) {
    display: none;
  }
`;

const ActionButton = styled.button<{ $danger?: boolean }>`
  flex: none;
  padding: 4px 6px;
  border: none;
  border-radius: 8px;
  background: none;
  color: ${({ $danger }) => ($danger ? COLORS.rdDangerText : COLORS.rdTextBody)};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: normal;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }
`;

const Confirm = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
`;

const ConfirmText = styled.span`
  color: ${COLORS.rdTextInk};
  font-size: 13.5px;
  font-weight: 500;
`;

const QuietButton = styled.button`
  padding: 0;
  border: none;
  background: none;
  color: ${COLORS.rdTextQuiet};
  font: inherit;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
`;

const DangerButton = styled.button`
  padding: 4px 10px;
  border: none;
  border-radius: 8px;
  background: ${COLORS.rdDanger};
  color: ${COLORS.surface};
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  line-height: normal;
  cursor: pointer;
`;

const Empty = styled.p`
  margin: 0;
  padding: 32px 20px;
  border-bottom: 1px solid ${COLORS.rdCardDivider};
  color: ${COLORS.rdTextSubtle};
  font-size: 14px;
`;
