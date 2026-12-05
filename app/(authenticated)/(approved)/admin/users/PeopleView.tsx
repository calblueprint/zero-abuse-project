"use client";

import type { SubmitEvent } from "react";
import type { RowAction } from "./PersonRow";
import type {
  ActionResult,
  PeopleResult,
  PeopleTab,
  PeopleView as PeopleViewState,
  PersonRecord,
} from "./view";
import { useEffect, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styled from "styled-components";
import RemoveIcon from "@/assets/icons/atlas/remove.svg";
import SearchIcon from "@/assets/icons/atlas/search.svg";
import { Card } from "@/components/AppShell";
import Toast, { useToast } from "@/components/Toast";
import COLORS from "@/styles/colors";
import { AtlasQuietButton } from "@/styles/controls";
import { onest } from "@/styles/fonts";
import AccessFilters from "./AccessFilters";
import {
  approveUser,
  demoteUser,
  promoteUser,
  rejectUser,
  restoreUser,
  revokeUser,
  undoApproval,
} from "./actions";
import InvitePerson from "./InvitePerson";
import PeopleSortDropdown from "./PeopleSortDropdown";
import PersonAvatar from "./PersonAvatar";
import PersonRow from "./PersonRow";
import {
  ACCESS_LABELS,
  DATE_LABELS,
  displayName,
  PEOPLE_NOTICES,
  peopleQuery,
} from "./view";

const TABS: { tab: PeopleTab; label: string }[] = [
  { tab: "all", label: "All" },
  { tab: "requests", label: "Requests" },
  { tab: "admins", label: "Admins" },
  { tab: "revoked", label: "Revoked" },
];

const ACTIONS: Record<RowAction, (userId: string) => Promise<ActionResult>> = {
  approve: approveUser,
  decline: rejectUser,
  restore: restoreUser,
  "make-admin": promoteUser,
  "remove-admin": demoteUser,
  revoke: revokeUser,
};

// Instant actions that show a toast with Undo instead of asking first.
const UNDOABLE: Partial<
  Record<
    RowAction,
    {
      message: (name: string) => string;
      undo: (userId: string, decidedAt?: string) => Promise<ActionResult>;
    }
  >
> = {
  approve: {
    message: name => `${name} can now use Atlas as a member`,
    undo: (userId, decidedAt) => undoApproval(userId, decidedAt ?? ""),
  },
  "make-admin": {
    message: name => `${name} is now an admin`,
    undo: demoteUser,
  },
  "remove-admin": {
    message: name => `${name} is no longer an admin`,
    undo: promoteUser,
  },
};

const EMPTY_TABS: Record<PeopleTab, string> = {
  all: "No people yet.",
  requests: "No one is waiting for access.",
  admins: "No admins yet.",
  revoked: "No one’s access has been revoked.",
};

type PeopleViewProps = {
  view: PeopleViewState;
  result: PeopleResult;
  currentUserId: string;
  // The server's render time, so dates match during hydration.
  now: string;
};

export default function PeopleView({
  view,
  result,
  currentUserId,
  now,
}: PeopleViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const { toast, showToast, hideToast } = useToast();
  const activeTabRef = useRef<HTMLAnchorElement>(null);
  const busy = useRef(false);
  const wasPending = useRef(false);
  // The row the last action changed, to put focus back on.
  const actedOn = useRef<string | null>(null);
  const href = (patch: Partial<PeopleViewState>) =>
    `/admin/users${peopleQuery(view, patch)}`;

  const viewKey = peopleQuery(view);
  const [noticeView, setNoticeView] = useState(viewKey);

  // A notice is about the list it appeared on; drop it on navigation.
  if (noticeView !== viewKey) {
    setNoticeView(viewKey);
    setNotice(null);
  }

  // One action at a time: Next stalled when a second server action started
  // while the first was still in flight. Returns whether the action started.
  const run = (
    action: () => Promise<ActionResult>,
    onDone?: (decidedAt?: string) => void,
  ) => {
    if (busy.current) return false;

    busy.current = true;
    setNotice(null);
    startTransition(async () => {
      try {
        const outcome = await action();
        if (outcome.ok) onDone?.(outcome.decidedAt);
        else setNotice(PEOPLE_NOTICES[outcome.notice]);
      } finally {
        busy.current = false;
      }
    });
    return true;
  };

  const handleAction = (action: RowAction, person: PersonRecord) => {
    const undoable = UNDOABLE[action];
    const showUndo =
      undoable &&
      ((decidedAt?: string) =>
        showToast(undoable.message(displayName(person)), {
          label: "Undo",
          onClick: () => {
            // Keep the toast if another change is still running.
            if (run(() => undoable.undo(person.userId, decidedAt))) {
              actedOn.current = person.userId;
              hideToast();
            }
          },
        }));

    if (run(() => ACTIONS[action](person.userId), showUndo)) {
      actedOn.current = person.userId;
    }
  };

  // An action can swap the focused button (Revoke → Restore) or remove the
  // row from this tab. Focus the row's new button, or the tab, instead of
  // dropping focus to <body>.
  useEffect(() => {
    if (isPending) {
      wasPending.current = true;
      return;
    }
    if (!wasPending.current) return;

    wasPending.current = false;
    if (!document.activeElement || document.activeElement === document.body) {
      const button = document.querySelector<HTMLElement>(
        `[data-person-id="${actedOn.current}"] [data-row-actions] button`,
      );
      (button ?? activeTabRef.current)?.focus();
    }
  }, [isPending]);

  const submitSearch = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = new FormData(event.currentTarget).get("q");
    router.push(href({ q: typeof q === "string" ? q : "" }));
  };

  const { rows, requests } = result;
  const filtered = Boolean(view.q.trim() || view.access.length);

  return (
    <Page className={onest.className}>
      <Heading>
        <h1>People</h1>
        <InvitePerson />
      </Heading>
      <Toolbar>
        <SearchForm onSubmit={submitSearch} role="search">
          <Image src={SearchIcon} alt="" width={18} height={18} />
          <input
            key={view.q}
            aria-label="Search people"
            defaultValue={view.q}
            name="q"
            placeholder="Search by name, email or organization"
            type="search"
          />
        </SearchForm>
        <AccessFilters counts={result.accessCounts} view={view} />
        <PeopleSortDropdown view={view} />
      </Toolbar>
      {view.access.length > 0 && (
        <Chips aria-label="Applied filters">
          {view.access.map(status => (
            <Chip
              key={status}
              aria-label={`Remove filter: Access ${ACCESS_LABELS[status]}`}
              href={href({
                access: view.access.filter(item => item !== status),
              })}
            >
              Access: <strong>{ACCESS_LABELS[status]}</strong>
              <Image src={RemoveIcon} alt="" width={12} height={12} />
            </Chip>
          ))}
          <ClearAll href={href({ access: [] })}>Clear all</ClearAll>
        </Chips>
      )}
      <Tabs aria-label="People categories">
        {TABS.map(({ tab, label }) => {
          const active = view.tab === tab;
          const count = result.tabCounts[tab];
          return (
            <Tab
              key={tab}
              ref={active ? activeTabRef : undefined}
              $active={active}
              aria-current={active ? "page" : undefined}
              href={href({ tab })}
            >
              {label}
              <Count
                $tone={
                  tab === "requests" && count > 0
                    ? "accent"
                    : active
                      ? "muted"
                      : "neutral"
                }
              >
                {count}
              </Count>
            </Tab>
          );
        })}
      </Tabs>
      {notice && <Notice role="alert">{notice}</Notice>}
      <Results>
        {view.tab === "all" && requests.length > 0 && (
          <Banner>
            <Stack>
              {requests.slice(0, 3).map(person => (
                <PersonAvatar
                  key={person.userId}
                  person={person}
                  ring={COLORS.atlasWarningTint}
                  size={24}
                />
              ))}
            </Stack>
            <span>
              {requests.length === 1
                ? "1 person is waiting for access"
                : `${requests.length} people are waiting for access`}
            </span>
            <BannerLink href={href({ tab: "requests" })}>
              Review requests →
            </BannerLink>
          </Banner>
        )}
        {rows.length > 0 ? (
          <ListScroll>
            <List aria-label="People">
              <ColumnLabels aria-hidden="true">
                <span />
                <span>Organization</span>
                <span>Access</span>
                <span>{DATE_LABELS[view.tab]}</span>
                <span />
              </ColumnLabels>
              {/* Keyed by view too, so an open confirm resets on navigation. */}
              {rows.map(person => (
                <PersonRow
                  key={`${viewKey}|${person.userId}`}
                  busy={isPending}
                  isSelf={person.userId === currentUserId}
                  now={now}
                  onAction={handleAction}
                  person={person}
                  tab={view.tab}
                />
              ))}
            </List>
          </ListScroll>
        ) : (
          <Empty>
            {filtered
              ? "No people match your search and filters."
              : EMPTY_TABS[view.tab]}
          </Empty>
        )}
      </Results>
      {result.total > 0 && (
        <Pagination aria-label="Pages">
          <Range>
            {result.shownThrough} of {result.total}
          </Range>
          {result.page > 1 ? (
            <PageButton as={Link} href={href({ page: result.page - 1 })}>
              Previous
            </PageButton>
          ) : (
            <PageButton disabled type="button">
              Previous
            </PageButton>
          )}
          {result.page < result.pageCount ? (
            <PageButton as={Link} href={href({ page: result.page + 1 })}>
              Next
            </PageButton>
          ) : (
            <PageButton disabled type="button">
              Next
            </PageButton>
          )}
        </Pagination>
      )}
      <Toast toast={toast} variant="atlas" />
    </Page>
  );
}

const Page = styled(Card)`
  gap: 20px;
  padding: 72px 60px 48px;
  color: ${COLORS.atlasInk};

  @media (max-width: 760px) {
    padding: 32px 16px 24px;
  }
`;

const Heading = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 28px;

  h1 {
    color: ${COLORS.atlasInk};
    font-size: 34px;
    font-weight: 500;
    line-height: normal;
  }
`;

const Toolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

const SearchForm = styled.form`
  display: flex;
  flex: 1 1 280px;
  align-items: center;
  gap: 10px;
  height: 40px;
  padding: 0 14px;
  border: 1px solid ${COLORS.atlasBorderInput};
  border-radius: 999px;
  background: ${COLORS.surface};
  box-shadow: 0 1px 1px rgba(23, 23, 28, 0.05);

  &:focus-within {
    border-color: ${COLORS.atlasAccent};
  }

  input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: none;
    color: ${COLORS.atlasInk};
    font: inherit;
    font-size: 14px;
    line-height: 20px;
    outline: none;
  }

  input::placeholder {
    color: ${COLORS.atlasPlaceholder};
  }
`;

const Chips = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

const Chip = styled(Link)`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px 7px 14px;
  border-radius: 999px;
  background: ${COLORS.atlasAccentTint};
  color: ${COLORS.atlasAccent};
  font-size: 13.5px;
  font-weight: 500;
  text-decoration: none;

  strong {
    font-weight: 600;
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.atlasAccent};
    outline-offset: 2px;
  }
`;

const ClearAll = styled(Link)`
  color: ${COLORS.atlasQuietText};
  font-size: 13.5px;
  font-weight: 500;
  text-decoration: none;

  &:hover {
    color: ${COLORS.atlasInk};
  }
`;

const Tabs = styled.nav`
  display: flex;
  gap: 28px;
  overflow-x: auto;
  border-bottom: 1px solid ${COLORS.atlasBorder};
`;

const Tab = styled(Link)<{ $active: boolean }>`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  height: 44px;
  border-bottom: 2px solid
    ${({ $active }) => ($active ? COLORS.atlasAccent : "transparent")};
  color: ${({ $active }) =>
    $active ? COLORS.atlasInk : COLORS.atlasSecondaryAlt};
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  text-decoration: none;
  white-space: nowrap;

  &:hover {
    color: ${COLORS.atlasInk};
  }
`;

const COUNT_TONES = {
  accent: { background: COLORS.atlasAccentTint, color: COLORS.atlasAccent },
  muted: { background: COLORS.atlasNeutral, color: COLORS.atlasPlaceholder },
  neutral: { background: COLORS.atlasNeutral, color: COLORS.atlasInkSoft },
};

const Count = styled.span<{ $tone: keyof typeof COUNT_TONES }>`
  padding: 1px 8px;
  border-radius: 999px;
  background: ${({ $tone }) => COUNT_TONES[$tone].background};
  color: ${({ $tone }) => COUNT_TONES[$tone].color};
  font-size: 13px;
  font-weight: 400;
  line-height: 18px;
`;

const Notice = styled.p`
  padding: 12px 14px;
  border-radius: 12px;
  background: ${COLORS.tagRedTint};
  color: ${COLORS.tagRedText};
  font-size: 13.5px;
`;

const Results = styled.section`
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
`;

const Banner = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  background: ${COLORS.atlasWarningTint};
  color: ${COLORS.atlasInk};
  font-size: 13.5px;
  font-weight: 500;
`;

const Stack = styled.span`
  display: flex;

  > span + span {
    margin-left: -6px;
  }
`;

const BannerLink = styled(Link)`
  margin-left: auto;
  color: ${COLORS.atlasWarningText};
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const ListScroll = styled.div`
  overflow-x: auto;
`;

const List = styled.div`
  display: grid;
  grid-template-columns: minmax(200px, 1fr) 230px 110px 120px auto;
  column-gap: 16px;
  min-width: 760px;
`;

const ColumnLabels = styled.div`
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  padding: 0 8px 10px;
  border-bottom: 1px solid ${COLORS.atlasDivider};
  color: ${COLORS.atlasTertiary};
  font-size: 12.5px;
`;

const Empty = styled.p`
  padding: 24px 8px;
  border-top: 1px solid ${COLORS.atlasDivider};
  color: ${COLORS.atlasSecondary};
  font-size: 14px;
`;

const Pagination = styled.nav`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const Range = styled.p`
  flex: 1;
  color: ${COLORS.atlasSecondaryAlt};
  font-size: 13px;
  line-height: 18px;
`;

const PageButton = styled(AtlasQuietButton)`
  height: 32px;
  text-decoration: none;
`;
