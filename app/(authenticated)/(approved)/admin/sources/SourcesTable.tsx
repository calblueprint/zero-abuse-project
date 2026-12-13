"use client";

import type { SortDirection } from "@/lib/validation/search-params";
import type { KeyboardEvent } from "react";
import type { CrawlHealth, SourceRecord, SourceSort } from "./view";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import styled, { css } from "styled-components";
import EditIcon from "@/assets/icons/edit.svg";
import MoreIcon from "@/assets/icons/more.svg";
import CrawlIcon from "@/assets/icons/source-crawl.svg";
import PauseIcon from "@/assets/icons/source-pause.svg";
import RemoveIcon from "@/assets/icons/source-remove.svg";
import ViewIcon from "@/assets/icons/source-view.svg";
import LocalDate from "@/components/LocalDate";
import SortHeader from "@/components/SortHeader";
import SourceIcon from "@/components/SourceIcon";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import COLORS from "@/styles/colors";
import { popoverSurface } from "@/styles/popover";
import CredibilityPopover from "./CredibilityPopover";
import { getCredibilityLabel } from "./validation";
import { displayUrl, formatTimeAgo, getCrawlHealth } from "./view";

type SourcesTableProps = {
  isAdmin: boolean;
  rows: SourceRecord[];
  now: number;
  // Disables every row's action while a status change is saving.
  pendingId: string | null;
  onDeactivate: (source: SourceRecord) => void;
  onReactivate: (source: SourceRecord) => void;
  onView: (source: SourceRecord) => void;
  onEdit: (source: SourceRecord) => void;
  sort: SourceSort;
  dir: SortDirection;
  onSort: (sort: SourceSort) => void;
};

const COLUMNS: [SourceSort, string][] = [
  ["name", "Source"],
  ["type", "Type"],
  ["tier", "Credibility"],
  ["used", "Used in"],
  ["status", "Status"],
  ["last-crawled", "Last crawled"],
];

export default function SourcesTable({
  isAdmin,
  rows,
  now,
  pendingId,
  onDeactivate,
  onReactivate,
  onView,
  onEdit,
  sort,
  dir,
  onSort,
}: SourcesTableProps) {
  const [removingId, setRemovingId] = useState<string | null>(null);
  return (
    <Scroller>
      <Table>
        <colgroup>
          <col style={{ width: 264 }} />
          <col style={{ width: 146 }} />
          <col style={{ width: 116 }} />
          <col style={{ width: 136 }} />
          <col style={{ width: 186 }} />
          <col style={{ width: 116 }} />
          <col style={{ width: 100 }} />
        </colgroup>
        <thead>
          <tr>
            {COLUMNS.map(([column, label]) => {
              const header = (
                <SortHeader
                  label={label}
                  direction={sort === column ? dir : null}
                  onSort={() => onSort(column)}
                />
              );
              return (
                <Th
                  key={column}
                  scope="col"
                  aria-sort={
                    sort !== column
                      ? undefined
                      : dir === "asc"
                        ? "ascending"
                        : "descending"
                  }
                >
                  {column === "tier" ? (
                    <CredibilityPopover heading={header} />
                  ) : (
                    header
                  )}
                </Th>
              );
            })}
            <Th scope="col">
              <VisuallyHidden>Actions</VisuallyHidden>
            </Th>
          </tr>
        </thead>
        <tbody>
          {rows.map(source => (
            <SourceRow
              key={source.sourceId}
              source={source}
              isAdmin={isAdmin}
              now={now}
              actionsDisabled={pendingId !== null}
              onDeactivate={onDeactivate}
              onReactivate={onReactivate}
              onView={onView}
              onEdit={onEdit}
              removing={removingId === source.sourceId}
              onRemove={() => setRemovingId(source.sourceId)}
              onCancelRemove={() => setRemovingId(null)}
            />
          ))}
        </tbody>
      </Table>
    </Scroller>
  );
}

type SourceRowProps = {
  isAdmin: boolean;
  source: SourceRecord;
  now: number;
  actionsDisabled: boolean;
  onDeactivate: (source: SourceRecord) => void;
  onReactivate: (source: SourceRecord) => void;
  onView: (source: SourceRecord) => void;
  onEdit: (source: SourceRecord) => void;
  removing: boolean;
  onRemove: () => void;
  onCancelRemove: () => void;
};

function SourceRow({
  isAdmin,
  source,
  now,
  actionsDisabled,
  onDeactivate,
  onReactivate,
  onView,
  onEdit,
  removing,
  onRemove,
  onCancelRemove,
}: SourceRowProps) {
  const health = getCrawlHealth(source, now);
  const timeAgo = source.lastCrawledAt
    ? formatTimeAgo(source.lastCrawledAt, now)
    : null;

  return (
    <tr data-source-id={source.sourceId}>
      <Td>
        <SourceIdentity>
          <SourceIcon name={source.name} baseUrl={source.baseUrl} />
          <SourceText>
            <SourceName
              type="button"
              title={source.name}
              onClick={() => onView(source)}
            >
              {source.name}
            </SourceName>
            {source.baseUrl && (
              <SourceUrl href={source.baseUrl} target="_blank" rel="noreferrer">
                {displayUrl(source.baseUrl)}
              </SourceUrl>
            )}
          </SourceText>
        </SourceIdentity>
      </Td>
      <Td>{source.type ? <Body>{source.type}</Body> : <Muted>—</Muted>}</Td>
      <Td>
        <Body>{getCredibilityLabel(source.tier) ?? <Muted>—</Muted>}</Body>
      </Td>
      {removing ? (
        <ConfirmCell colSpan={4}>
          <InlineConfirm>
            <ConfirmText>
              Remove {source.name}? Incidents will remain in library.
            </ConfirmText>
            <CancelRemove type="button" onClick={onCancelRemove}>
              Cancel
            </CancelRemove>
            <RemoveButton
              type="button"
              disabled
              title="Source removal is not available yet"
            >
              Remove
            </RemoveButton>
          </InlineConfirm>
        </ConfirmCell>
      ) : (
        <>
          <Td>
            <UsageLink
              href={`/library?view=items&sourceId=${encodeURIComponent(source.sourceId)}`}
            >
              {source.usageCount}{" "}
              {source.usageCount === 1 ? "incident" : "incidents"}
            </UsageLink>
          </Td>
          <Td>
            <Health>
              <StatusDot $status={health.status} />
              {health.label}
            </Health>
          </Td>
          <Td>
            <Meta>
              {!source.lastCrawledAt
                ? "Never"
                : (timeAgo ?? (
                    <LocalDate
                      value={source.lastCrawledAt}
                      locale="en-GB"
                      options={{ day: "numeric", month: "short" }}
                    />
                  ))}
            </Meta>
          </Td>
          <Td>
            {isAdmin && (
              <Actions>
                {source.isActive &&
                  (health.status === "failing" ||
                    health.status === "delayed") && (
                    <TryAgainButton
                      type="button"
                      disabled
                      title="Manual crawling is not available yet"
                    >
                      Try again
                    </TryAgainButton>
                  )}
                <RowMenu
                  source={source}
                  disabled={actionsDisabled}
                  onDeactivate={onDeactivate}
                  onReactivate={onReactivate}
                  onEdit={onEdit}
                  onRemove={onRemove}
                />
              </Actions>
            )}
          </Td>
        </>
      )}
    </tr>
  );
}

type RowMenuProps = {
  source: SourceRecord;
  disabled: boolean;
  onDeactivate: (source: SourceRecord) => void;
  onReactivate: (source: SourceRecord) => void;
  onEdit: (source: SourceRecord) => void;
  onRemove: () => void;
};

function RowMenu({
  source,
  disabled,
  onDeactivate,
  onReactivate,
  onEdit,
  onRemove,
}: RowMenuProps) {
  const menu = useAnchoredPopover({ align: "end" });
  const handleShortcut = (event: KeyboardEvent) => {
    if (!menu.isOpen || disabled) return;
    const key = event.key.toLowerCase();
    if (key !== "e" && key !== "p") return;
    event.preventDefault();
    menu.close();
    if (key === "e") onEdit(source);
    else if (source.isActive) onDeactivate(source);
    else onReactivate(source);
  };

  return (
    <>
      <MoreButton
        {...menu.anchorProps}
        type="button"
        disabled={disabled}
        aria-label={`Actions for ${source.name}`}
        onKeyDown={handleShortcut}
      >
        <Image src={MoreIcon} alt="" width={20} height={20} />
      </MoreButton>
      <Menu {...menu.popoverProps} onKeyDown={handleShortcut}>
        <MenuItem
          as={Link}
          href={`/library?view=items&sourceId=${encodeURIComponent(source.sourceId)}`}
          onClick={() => menu.close()}
        >
          <Image src={ViewIcon} alt="" width={16} height={16} />
          View incidents
        </MenuItem>
        <MenuItem
          type="button"
          onClick={() => {
            menu.close();
            onEdit(source);
          }}
        >
          <Image src={EditIcon} alt="" width={16} height={16} />
          Edit source
          <Shortcut aria-hidden="true">E</Shortcut>
        </MenuItem>
        <MenuItem type="button" disabled title="Crawl now is not available yet">
          <Image src={CrawlIcon} alt="" width={16} height={16} />
          Crawl now
        </MenuItem>
        <MenuDivider />
        <MenuItem
          type="button"
          onClick={() => {
            menu.close();
            menu.anchorRef.current?.focus();
            if (source.isActive) onDeactivate(source);
            else onReactivate(source);
          }}
        >
          <Image src={PauseIcon} alt="" width={16} height={16} />
          {source.isActive ? "Pause crawling" : "Resume crawling"}
          <Shortcut aria-hidden="true">P</Shortcut>
        </MenuItem>
        <MenuDivider />
        <MenuItem
          type="button"
          $danger
          onClick={() => {
            menu.close();
            onRemove();
          }}
        >
          <Image src={RemoveIcon} alt="" width={16} height={16} />
          Remove source
        </MenuItem>
      </Menu>
    </>
  );
}

// Positioned so the visually hidden header label is clipped here too.
const Scroller = styled.div`
  position: relative;
  overflow-x: auto;
`;

const Table = styled.table`
  width: 100%;
  min-width: 1064px;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
`;

const cell = css`
  padding: 0 8px;

  &:first-child {
    padding-left: 8px;
  }

  &:last-child {
    padding-right: 8px;
  }
`;

const Th = styled.th`
  ${cell}
  height: 31px;
  color: ${COLORS.mutedText};
  font-size: 13px;
  font-weight: 400;
  line-height: 18px;
  text-align: left;
  white-space: nowrap;
`;

// Match the design’s compact 60px source rows.
const Td = styled.td`
  ${cell}
  height: 60px;
  padding-top: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid ${COLORS.divider};
  font-size: 14px;
  line-height: 20px;
  vertical-align: middle;
`;

const Actions = styled.div`
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 16px;
`;

const TryAgainButton = styled.button`
  flex: 0 0 auto;
  padding: 0;
  border: 0;
  background: none;
  color: #1c4ab8;
  font: inherit;
  font-size: 13px;
  line-height: 17px;
  opacity: 0.55;
  cursor: not-allowed;
`;

const ellipsis = css`
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const SourceName = styled.button`
  ${ellipsis}
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: ${COLORS.inkText};
  font-size: 14px;
  font-weight: 500;
  line-height: 18px;
  letter-spacing: -0.1px;
  text-align: left;
  cursor: pointer;
  &:hover {
    text-decoration: underline;
  }
`;

const SourceIdentity = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
`;

const SourceText = styled.div`
  min-width: 0;
  flex: 1;
`;

const ConfirmCell = styled(Td)`
  padding-right: 8px !important;
`;

const InlineConfirm = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  min-width: 0;
`;
const ConfirmText = styled.span`
  overflow: hidden;
  color: #18181b;
  font-size: 13.5px;
  font-weight: 500;
  line-height: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
const CancelRemove = styled.button`
  flex: 0 0 auto;
  padding: 0;
  border: 0;
  background: none;
  color: #52525b;
  font: inherit;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
`;
const RemoveButton = styled.button`
  flex: 0 0 auto;
  min-width: 68px;
  height: 24px;
  padding: 4px 10px;
  border: 0;
  border-radius: 8px;
  background: #d64b35;
  color: #fff;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  opacity: 0.55;
  cursor: not-allowed;
`;

const UsageLink = styled(Link)`
  color: #1c4ab8;
  font-size: 13px;
  text-decoration: none;
  &:hover {
    text-decoration: underline;
  }
`;

const SourceUrl = styled.a`
  ${ellipsis}
  color: ${COLORS.secondaryText};
  font-size: 13px;
  line-height: 18px;
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const Body = styled.span`
  display: block;
  color: ${COLORS.inkText};
  font-size: 14px;
  line-height: 20px;
  white-space: nowrap;
`;

const Meta = styled.span`
  display: block;
  color: ${COLORS.secondaryText};
  font-size: 13px;
  line-height: 18px;
  white-space: nowrap;
`;

const Muted = styled.span`
  color: ${COLORS.mutedText};
`;

const Health = styled(Meta)`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const MoreButton = styled.button`
  display: flex;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: none;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: ${COLORS.canvas};
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
`;

const Menu = styled.div`
  ${popoverSurface}
  width: 230px;
  padding: 6px 0;
  border: 1px solid #e4e4e7;
  border-radius: 10px;
  box-shadow:
    0 1px 1.5px rgba(0, 0, 0, 0.04),
    0 8px 12px rgba(0, 0, 0, 0.08);

  &:popover-open {
    display: flex;
    flex-direction: column;
    gap: 0;
  }
`;

const MenuItem = styled.button<{ $danger?: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 32px;
  padding: 7px 14px;
  border: none;
  background: none;
  color: ${({ $danger }) => ($danger ? "#b42318" : "#18181b")};
  font: inherit;
  font-size: 14px;
  line-height: 18px;
  text-align: left;
  text-decoration: none;
  cursor: pointer;

  &:hover:not(:disabled),
  &:focus-visible {
    background: ${COLORS.canvas};
    outline: none;
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
`;

const Shortcut = styled.span`
  margin-left: auto;
  color: #a1a1aa;
  font-size: 13px;
`;

const MenuDivider = styled.div`
  height: 1px;
  margin: 6px 0;
  background: #eeeef0;
`;

const VisuallyHidden = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
`;

const StatusDot = styled.span<{ $status: CrawlHealth["status"] }>`
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
  background: ${({ $status }) =>
    $status === "healthy"
      ? "#16a34a"
      : $status === "failing"
        ? "#dc2626"
        : $status === "delayed"
          ? "#d97706"
          : COLORS.mutedText};
`;
