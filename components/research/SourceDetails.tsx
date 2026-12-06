"use client";

import type { IncidentRef, SourceDocument } from "@/lib/library/incidents";
import styled from "styled-components";
import {
  formatLongDate,
  formatShortDate,
} from "@/app/(authenticated)/(approved)/admin/users/view";
import { SOURCE_FORMAT_LABELS } from "@/lib/library/incidents";
import { sourceDomain } from "@/lib/library/rows";
import COLORS from "@/styles/colors";
import SourceIcon from "./SourceIcon";
import { QuietLink } from "./styles";

// "Report, United States, 13 Oct"
function incidentLine(incident: IncidentRef, nowIso: string) {
  return [
    incident.type,
    incident.location,
    incident.publishedAt && formatShortDate(incident.publishedAt, nowIso),
  ]
    .filter(Boolean)
    .join(", ");
}

export default function SourceDetails({
  document,
  uses,
  incidentId,
  nowIso,
}: {
  document: SourceDocument;
  // Every incident citing this document, this one included.
  uses: IncidentRef[];
  incidentId: string;
  nowIso: string;
}) {
  const domain = sourceDomain(document.url, document.url);
  const facts: [string, string][] = [
    ["Type", document.docType ?? "—"],
    ["Publisher", document.publisher ?? domain],
    [
      "Published",
      document.publishedAt ? formatLongDate(document.publishedAt) : "—",
    ],
    ["Credibility", document.credibility ?? "Not rated"],
    ["Added by", document.addedBy ?? "Crawler"],
    ["Format", SOURCE_FORMAT_LABELS[document.format]],
  ];
  // This incident first, then the newest.
  const ordered = [...uses].sort((a, b) =>
    a.id === incidentId
      ? -1
      : b.id === incidentId
        ? 1
        : (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""),
  );

  return (
    <>
      <Heading>{document.title?.trim() || domain}</Heading>
      <Pill>
        <SourceIcon domain={domain} name={document.publisher} />
        {domain}
      </Pill>
      {document.description && (
        <Description>{document.description}</Description>
      )}
      <DetailsCard>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </DetailsCard>
      <UsesLabel>
        Used as evidence in{" "}
        <span>
          {ordered.length} {ordered.length === 1 ? "incident" : "incidents"}
        </span>
      </UsesLabel>
      <UsesCard>
        {ordered.map(incident => (
          <li key={incident.id}>
            <div>
              <strong>{incident.title}</strong>
              <small>{incidentLine(incident, nowIso)}</small>
            </div>
            {incident.id === incidentId ? (
              <ThisTag>This incident</ThisTag>
            ) : (
              <QuietLink href={`/accidents/${incident.id}`}>
                Open page
              </QuietLink>
            )}
          </li>
        ))}
      </UsesCard>
    </>
  );
}

const Heading = styled.h2`
  color: ${COLORS.rdTextInk};
  font-size: 22px;
  font-weight: 500;
  line-height: normal;
  overflow-wrap: anywhere;
`;

const Pill = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 7px;
  width: fit-content;
  margin-top: 10px;
  padding: 5px 11px 5px 6px;
  border-radius: 999px;
  background: ${COLORS.rdTintNeutral};
  color: ${COLORS.rdTextBody};
  font-size: 13px;
`;

const Description = styled.p`
  margin-top: 10px;
  color: ${COLORS.rdTextQuiet};
  font-size: 14px;
  line-height: 22px;
`;

const DetailsCard = styled.dl`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px 16px;
  margin-top: 22px;
  padding: 14px 16px;
  border-radius: 14px;
  background: ${COLORS.atlasPanel};

  > div {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  > div > dt {
    color: ${COLORS.rdTextSubtle};
    font-size: 12.5px;
  }

  > div > dd {
    color: ${COLORS.rdTextInk};
    font-size: 13.5px;
    font-weight: 500;
    overflow-wrap: anywhere;
  }

  @media (max-width: 420px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

const UsesLabel = styled.p`
  margin: 24px 0 8px;
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  font-weight: 500;

  span {
    color: ${COLORS.rdTextFaint};
    font-weight: 400;
  }
`;

const UsesCard = styled.ul`
  overflow: hidden;
  border: 1px solid #e7e7ea;
  border-radius: 14px;
  list-style: none;

  li {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 11px 10px 11px 14px;
  }

  li + li {
    border-top: 1px solid #f0f0f2;
  }

  li > div {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  strong {
    overflow: hidden;
    color: ${COLORS.rdTextInk};
    font-size: 14px;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  small {
    color: ${COLORS.rdTextSubtle};
    font-size: 12.5px;
  }
`;

const ThisTag = styled.span`
  flex-shrink: 0;
  padding: 2px 7px;
  border-radius: 4px;
  background: ${COLORS.rdTagNeutralTint};
  color: ${COLORS.rdTagNeutralText};
  font-size: 13px;
`;
