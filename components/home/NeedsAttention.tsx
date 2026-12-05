import type { LatestPattern } from "@/db/queries/patterns";
import styled, { css } from "styled-components";
import {
  RowMeta,
  RowText,
  RowTitle,
  SectionHeading,
  SectionTitle,
} from "@/components/home/styles";
import LocalDate from "@/components/LocalDate";
import COLORS from "@/styles/colors";

type NeedsAttentionProps = {
  patterns: LatestPattern[];
  total: number;
};

export default function NeedsAttention({
  patterns,
  total,
}: NeedsAttentionProps) {
  return (
    <Section>
      <SectionHeading>
        <SectionTitle>Needs your attention</SectionTitle>
        {total > 0 && (
          <Count>
            Showing {patterns.length} of {total}
          </Count>
        )}
      </SectionHeading>
      {patterns.length === 0 ? (
        <Empty>No emerging patterns yet.</Empty>
      ) : (
        <List>
          {patterns.map(pattern => (
            <Card key={pattern.patternId}>
              <RowText>
                <RowTitle title={pattern.title}>{pattern.title}</RowTitle>
                <RowMeta>
                  Built from {pattern.itemCount}{" "}
                  {pattern.itemCount === 1 ? "accident" : "accidents"}
                  {pattern.emergedAt && (
                    <>
                      {" "}
                      · Surfaced{" "}
                      <LocalDate
                        value={pattern.emergedAt}
                        locale="en-GB"
                        options={{ day: "numeric", month: "short" }}
                      />
                    </>
                  )}
                </RowMeta>
              </RowText>
            </Card>
          ))}
        </List>
      )}
    </Section>
  );
}

const Section = styled.section`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
`;

const Count = styled.p`
  color: ${COLORS.secondaryText};
  font-size: 13px;
  line-height: 18px;
  white-space: nowrap;
`;

const List = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 8px;
  list-style: none;
`;

const cardStyles = css`
  padding: 0 18px;
  border: 1px solid ${COLORS.borderDefault};
  border-radius: 14px;
  background: ${COLORS.surface};
`;

const Card = styled.li`
  ${cardStyles}
`;

const Empty = styled.p`
  ${cardStyles}
  padding-block: 14px;
  color: ${COLORS.mutedText};
  font-size: 14px;
  line-height: 20px;
`;
