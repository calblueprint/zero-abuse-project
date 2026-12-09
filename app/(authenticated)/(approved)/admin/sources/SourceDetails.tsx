"use client";

import type { SourceRecord } from "./view";
import { useEffect, useState } from "react";
import Link from "next/link";
import styled from "styled-components";
import SourceIcon from "@/components/SourceIcon";
import { getSourceRelatedItems } from "./actions";
import { getCredibilityLabel } from "./validation";
import { displayUrl, formatTimeAgo, getCrawlHealth } from "./view";

type RelatedItem = Awaited<ReturnType<typeof getSourceRelatedItems>>[number];

export default function SourceDetails({
  source,
  now,
  isAdmin,
  onPause,
  onResume,
}: {
  source: SourceRecord;
  now: number;
  isAdmin: boolean;
  onPause: () => void;
  onResume: () => void;
}) {
  const [items, setItems] = useState<RelatedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const health = getCrawlHealth(source, now);
  const libraryUrl = `/library?view=items&sourceId=${encodeURIComponent(source.sourceId)}`;

  useEffect(() => {
    let active = true;
    getSourceRelatedItems(source.sourceId)
      .then(rows => {
        if (active) setItems(rows);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [source.sourceId]);

  return (
    <Content>
      <ScrollArea>
        <SourceHeading>
          <SourceIcon name={source.name} baseUrl={source.baseUrl} size={32} />
          <div>
            <Name>{source.name}</Name>
            {source.baseUrl && <Website>{displayUrl(source.baseUrl)}</Website>}
          </div>
        </SourceHeading>
        <Details>
          <Detail>
            <dt>Type</dt>
            <dd>{source.type ?? "—"}</dd>
          </Detail>
          <Detail>
            <dt>Credibility</dt>
            <dd>{getCredibilityLabel(source.tier) ?? "—"}</dd>
          </Detail>
          <Detail>
            <dt>Status</dt>
            <dd>
              <StatusDot $status={health.status} />
              {health.label}
            </dd>
          </Detail>
          <Detail>
            <dt>Last crawled</dt>
            <dd>
              {source.lastCrawledAt
                ? (formatTimeAgo(source.lastCrawledAt, now) ?? "—")
                : "Never"}
            </dd>
          </Detail>
          <Detail>
            <dt>Crawls</dt>
            <dd>Schedule unavailable</dd>
          </Detail>
          <Detail>
            <dt>Added</dt>
            <dd>
              {source.addedAt
                ? `${source.addedByName ? `By ${source.addedByName}, ` : ""}${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(source.addedAt))}`
                : "—"}
            </dd>
          </Detail>
        </Details>
        <SectionTitle>
          Incidents from this source <span>{source.usageCount}</span>
        </SectionTitle>
        {loading ? (
          <Message>Loading related items…</Message>
        ) : error ? (
          <Message>Could not load related items.</Message>
        ) : items.length === 0 ? (
          <Message>No intelligence items from this source yet.</Message>
        ) : (
          <Items>
            {items.map(item => (
              <Item key={item.itemId} href={`/accidents/${item.itemId}`}>
                <ItemText>
                  <strong>{item.title ?? "Untitled item"}</strong>
                  <span>
                    {[item.intelType, item.geography]
                      .filter(Boolean)
                      .join(", ") || "Intelligence item"}
                  </span>
                </ItemText>
                <span>
                  {item.date
                    ? new Intl.DateTimeFormat("en-GB", {
                        day: "numeric",
                        month: "short",
                      }).format(new Date(item.date))
                    : ""}
                </span>
              </Item>
            ))}
          </Items>
        )}
        <ViewAll href={libraryUrl}>
          View all {source.usageCount} incidents
        </ViewAll>
      </ScrollArea>
      <Footer>
        {isAdmin && (
          <FooterButton
            type="button"
            onClick={source.isActive ? onPause : onResume}
          >
            {source.isActive ? "Pause crawling" : "Resume crawling"}
          </FooterButton>
        )}
        {source.baseUrl && (
          <VisitSite href={source.baseUrl} target="_blank" rel="noreferrer">
            Visit site ↗
          </VisitSite>
        )}
      </Footer>
    </Content>
  );
}

const Content = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding-top: 20px;
`;
const ScrollArea = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
`;
const SourceHeading = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
`;
const Name = styled.h3`
  margin: 0;
  color: #18181b;
  font-size: 20px;
  font-weight: 500;
  line-height: 26px;
`;
const Website = styled.p`
  margin: 2px 0 0;
  color: #71717a;
  font-size: 13px;
  line-height: 17px;
`;
const Details = styled.dl`
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0 0 24px;
  padding: 14px 16px;
  border-radius: 14px;
  background: #f7f7f8;
`;
const Detail = styled.div`
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  align-items: center;
  min-height: 17px;
  font-size: 13.5px;
  line-height: 17px;

  dt {
    color: #71717a;
  }
  dd {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    margin: 0;
    color: #18181b;
  }
`;
const StatusDot = styled.span<{ $status: string }>`
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: ${({ $status }) => ($status === "healthy" ? "#16a34a" : $status === "delayed" ? "#d97706" : $status === "failing" ? "#dc2626" : "#a1a1aa")};
`;
const SectionTitle = styled.h3`
  margin: 0 0 4px;
  color: #71717a;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 16px;
  span {
    margin-left: 6px;
    color: #a1a1aa;
    font-weight: 400;
  }
`;
const Items = styled.div`
  display: flex;
  flex-direction: column;
`;
const Item = styled(Link)`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 59px;
  padding: 11px 0;
  border-bottom: 1px solid #f0f0f2;
  color: inherit;
  text-decoration: none;
  &:hover strong {
    text-decoration: underline;
  }
  > span {
    flex-shrink: 0;
    color: #71717a;
    font-size: 12.5px;
  }
`;
const ItemText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  strong {
    overflow: hidden;
    color: #18181b;
    font-size: 14px;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  span {
    color: #71717a;
    font-size: 12.5px;
  }
`;
const ViewAll = styled(Link)`
  display: block;
  margin-top: 8px;
  color: #1c4ab8;
  font-size: 13.5px;
  font-weight: 500;
  text-decoration: none;
  &:hover {
    text-decoration: underline;
  }
`;
const Message = styled.p`
  margin: 12px 0;
  color: #71717a;
  font-size: 13px;
`;
const Footer = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding-top: 14px;
  border-top: 1px solid #eeeef0;
`;
const FooterButton = styled.button`
  padding: 4px 10px;
  border: 0;
  border-radius: 8px;
  background: #f4f4f5;
  color: #18181b;
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
`;
const VisitSite = styled.a`
  margin-left: auto;
  padding: 4px 10px;
  border-radius: 8px;
  background: #f4f4f5;
  color: #18181b;
  font-size: 12.5px;
  font-weight: 500;
  text-decoration: none;
`;
