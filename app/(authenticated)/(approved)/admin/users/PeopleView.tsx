"use client";

import type { MouseEvent, SubmitEvent } from "react";
import type { InviteOutcome } from "./actions";
import type { PanelConfirm } from "./PersonPanel";
import type { RowAction } from "./PersonRow";
import type {
  ActionResult,
  DetailsChanges,
  PeopleResult,
  PeopleTab,
  PeopleView as PeopleViewState,
  PersonRecord,
} from "./view";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import styled from "styled-components";
import CloseIcon from "@/assets/icons/close.svg";
import SearchIcon from "@/assets/icons/search.svg";
import { Card } from "@/components/AppShell";
import SortHeader from "@/components/SortHeader";
import { TabButton, TabRow } from "@/components/Tabs";
import Toast, { useToast } from "@/components/Toast";
import { nextSort } from "@/lib/validation/search-params";
import COLORS from "@/styles/colors";
import { AtlasQuietButton } from "@/styles/controls";
import { onest } from "@/styles/fonts";
import AccessFilters from "./AccessFilters";
import {
  approveUser,
  cancelInvite,
  demoteUser,
  inviteUsers,
  promoteUser,
  rejectUser,
  resendInvite,
  restoreUser,
  revokeUser,
  undoApproval,
  updatePersonDetails,
} from "./actions";
import InvitePanel from "./InvitePanel";
import InvitePerson from "./InvitePerson";
import PersonAvatar from "./PersonAvatar";
import PersonPanel from "./PersonPanel";
import PersonRow from "./PersonRow";
import {
  ACCESS_LABELS,
  DATE_LABELS,
  displayName,
  PEOPLE_NOTICES,
  peopleQuery,
  SORT_DEFAULT_DIRS,
} from "./view";

const TABS: { tab: PeopleTab; label: string }[] = [
  { tab: "all", label: "All" },
  { tab: "requests", label: "Requests" },
  { tab: "invited", label: "Invited" },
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
  "resend-invite": resendInvite,
  "cancel-invite": cancelInvite,
};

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
  invited: "No invitations are waiting to be accepted.",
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
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [notice, setNotice] = useState<{
    text: string;
    personId: string | null;
  } | null>(null);
  const { toast, showToast, hideToast, holdToast } = useToast();
  const activeTabRef = useRef<HTMLAnchorElement>(null);
  const busy = useRef(false);
  const wasPending = useRef(false);
  const actedOn = useRef<string | null>(null);
  const href = (patch: Partial<PeopleViewState>) =>
    `/admin/users${peopleQuery(view, patch)}`;

  const viewKey = peopleQuery(view);
  const [noticeView, setNoticeView] = useState(viewKey);

  if (noticeView !== viewKey) {
    setNoticeView(viewKey);
    setNotice(null);
  }

  // One action at a time: Next stalled when a second server action started
  // while the first was still in flight. Returns whether the action started.
  // personId: who the action is about ("invite" for the invite panel), so a
  // failure shows next to it.
  const run = <T extends ActionResult | InviteOutcome>(
    action: () => Promise<T>,
    personId: string | null,
    onDone?: (outcome: Extract<T, { ok: true }>) => void,
  ) => {
    if (busy.current) return false;

    busy.current = true;
    setNotice(null);
    startTransition(async () => {
      try {
        const outcome = await action();
        const settled: ActionResult | InviteOutcome = outcome;
        if (settled.ok) onDone?.(outcome as Extract<T, { ok: true }>);
        else setNotice({ text: PEOPLE_NOTICES[settled.notice], personId });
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
      (({ decidedAt }: { decidedAt?: string }) =>
        showToast(undoable.message(displayName(person)), {
          label: "Undo",
          onClick: () => {
            // Keep the toast if another change is still running.
            if (
              run(() => undoable.undo(person.userId, decidedAt), person.userId)
            ) {
              actedOn.current = person.userId;
              hideToast();
            }
          },
        }));

    const onDone =
      action === "resend-invite"
        ? () => showToast(`Invite sent again to ${displayName(person)}`)
        : showUndo;

    if (run(() => ACTIONS[action](person.userId), person.userId, onDone)) {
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

  // The side panel. ?person= is set with the history API, so opening one
  // doesn't refetch the page; every list link leaves it out, closing it.
  const selectedId = searchParams.get("person");
  const { rows, requests } = result;
  const selected =
    [...rows, ...requests].find(person => person.userId === selectedId) ?? null;
  // Bumped on every open, so reopening the same person (e.g. Revoke access
  // from the menu) starts the panel fresh.
  const [opened, setOpened] = useState<{ key: number; confirm?: PanelConfirm }>(
    { key: 0 },
  );
  const dirty = useRef(false);
  const [hasEdits, setHasEdits] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const onDirtyChange = useCallback((value: boolean) => {
    dirty.current = value;
    setHasEdits(value);
  }, []);

  if (!selectedId && opened.confirm) setOpened({ key: opened.key });

  // Keep a panel with unsaved edits open even if its person leaves the list
  // or Back drops ?person=, so the edits aren't lost without asking.
  const [held, setHeld] = useState<PersonRecord | null>(null);
  if (selected && selected !== held) setHeld(selected);
  const panelPerson = selected ?? (hasEdits ? held : null);

  const guard = (next: () => void) => {
    if (dirty.current) setPendingLeave(() => next);
    else next();
  };

  const leave = (proceed: boolean) => {
    const next = pendingLeave;
    setPendingLeave(null);
    if (proceed && next) {
      dirty.current = false;
      next();
    }
  };

  const navigate = (target: string) => guard(() => router.push(target));

  const guardLink = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!dirty.current || event.metaKey || event.ctrlKey || event.shiftKey) {
      return;
    }
    event.preventDefault();
    navigate(event.currentTarget.getAttribute("href") ?? "/admin/users");
  };

  const setPersonParam = (id: string | null) => {
    const params = new URLSearchParams(window.location.search);
    if (id) params.set("person", id);
    else params.delete("person");

    const query = params.toString();
    const url = `${window.location.pathname}${query ? `?${query}` : ""}`;
    // A new history entry when opening, so Back closes the panel.
    if (id && !selectedId) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  };

  // The open person left this list (e.g. approved from Requests): drop the
  // param too, so an Undo doesn't bring the panel back.
  const hasPanel = panelPerson !== null;
  useEffect(() => {
    if (!selectedId || hasPanel || isPending) return;

    const params = new URLSearchParams(window.location.search);
    params.delete("person");
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`,
    );
  }, [selectedId, hasPanel, isPending]);

  const openPerson = (person: PersonRecord, confirm?: PanelConfirm) =>
    guard(() => {
      setInviting(false);
      setOpened(current => ({ key: current.key + 1, confirm }));
      setPersonParam(person.userId);
    });

  const closePanel = () =>
    guard(() => {
      const id = panelPerson?.userId;
      setHeld(null);
      setPersonParam(null);
      setTimeout(() =>
        document
          .querySelector<HTMLElement>(
            `[data-person-id="${id}"] [data-row-open]`,
          )
          ?.focus(),
      );
    });

  const saveDetails = (
    person: PersonRecord,
    changes: DetailsChanges,
    onSaved: () => void,
  ) =>
    run(
      () => updatePersonDetails(person.userId, changes),
      person.userId,
      () => onSaved(),
    );

  const [inviting, setInviting] = useState(false);
  // Read when an invite request finishes, which may be after the panel closed.
  const invitingRef = useRef(false);
  useEffect(() => {
    invitingRef.current = inviting;
  }, [inviting]);

  const closeInvite = () => guard(() => setInviting(false));

  const openInvite = () =>
    guard(() => {
      setInviting(true);
      if (selectedId) setPersonParam(null);
    });

  const sendInvites = (
    input: Parameters<typeof inviteUsers>[0],
    onSent: (outcome: Extract<InviteOutcome, { ok: true }>) => void,
  ) =>
    run(
      () => inviteUsers(input),
      "invite",
      outcome => {
        onSent(outcome);
        if (!outcome.failed.length) {
          onDirtyChange(false);
          setInviting(false);
        } else if (!invitingRef.current) {
          // The panel was closed mid-send; say what didn't go out.
          setNotice({
            text: `Invites needing attention: ${outcome.failed
              .map(item => `${item.email} (${item.reason})`)
              .join(", ")}`,
            personId: null,
          });
        }
        const sentMessage =
          outcome.sent.length === 1
            ? `Invite sent to ${outcome.sent[0]}`
            : outcome.sent.length
              ? `${outcome.sent.length} invites sent`
              : "";
        const repairedMessage =
          outcome.repaired.length === 1
            ? `Access saved for ${outcome.repaired[0]}`
            : outcome.repaired.length
              ? `Access saved for ${outcome.repaired.length} accepted invites`
              : "";
        const message = [sentMessage, repairedMessage]
          .filter(Boolean)
          .join(". ");
        if (message) showToast(message);
      },
    );

  const searchRef = useRef<HTMLInputElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The queries the field has asked for, newest last. Only a query from
  // somewhere else (Back, a link) is written into the field, so results
  // arriving for earlier keystrokes never replace what is being typed.
  const asked = useRef([view.q]);
  useEffect(() => {
    if (!asked.current.includes(view.q)) {
      if (searchRef.current) searchRef.current.value = view.q;
      asked.current = [view.q];
    } else if (asked.current.at(-1) === view.q) {
      asked.current = [view.q];
    }
  }, [view.q]);
  useEffect(() => () => clearTimeout(searchTimer.current), []);

  // Searching replaces the history entry, as it does on Sources, so Back
  // doesn't step through every keystroke.
  const search = (value: string) => {
    const q = value.trim();
    clearTimeout(searchTimer.current);
    if (q === asked.current.at(-1)) return;
    asked.current.push(q);
    guard(() => router.replace(href({ q }), { scroll: false }));
  };

  const submitSearch = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = new FormData(event.currentTarget).get("q");
    search(typeof q === "string" ? q : "");
  };

  const filtered = Boolean(view.q.trim() || view.access.length);

  return (
    <Page className={onest.className}>
      <Heading>
        <h1>People</h1>
        <InvitePerson onClick={openInvite} />
      </Heading>
      <Toolbar>
        <SearchForm onSubmit={submitSearch} role="search">
          <Image src={SearchIcon} alt="" width={18} height={18} />
          <input
            ref={searchRef}
            aria-label="Search people"
            defaultValue={view.q}
            name="q"
            placeholder="Search by name, email or organization"
            type="search"
            // Filter while typing, after a short pause. Emptying the field
            // shows everyone again at once.
            onChange={event => {
              const { value } = event.target;
              clearTimeout(searchTimer.current);
              if (!value.trim()) search("");
              else searchTimer.current = setTimeout(() => search(value), 250);
            }}
          />
        </SearchForm>
        <AccessFilters
          counts={result.accessCounts}
          navigate={navigate}
          view={view}
        />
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
              onClick={guardLink}
            >
              Access: <strong>{ACCESS_LABELS[status]}</strong>
              <RemoveMark aria-hidden="true" />
            </Chip>
          ))}
          <ClearAll href={href({ access: [] })} onClick={guardLink}>
            Clear all
          </ClearAll>
        </Chips>
      )}
      <Tabs as="nav" aria-label="People categories">
        {TABS.map(({ tab, label }) => {
          const active = view.tab === tab;
          const count = result.tabCounts[tab];
          return (
            <Tab
              as={Link}
              key={tab}
              ref={active ? activeTabRef : undefined}
              $selected={active}
              aria-current={active ? "page" : undefined}
              href={href({ tab })}
              onClick={guardLink}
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
      {notice &&
        notice.personId !== (inviting ? "invite" : panelPerson?.userId) && (
          <Notice role="alert">{notice.text}</Notice>
        )}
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
            <BannerLink href={href({ tab: "requests" })} onClick={guardLink}>
              Review requests →
            </BannerLink>
          </Banner>
        )}
        {rows.length > 0 ? (
          <ListScroll>
            <List aria-label="People">
              <ColumnLabels>
                {(
                  [
                    ["name", "Name"],
                    ["organization", "Organization"],
                    ["access", "Access"],
                    ["joined", DATE_LABELS[view.tab]],
                  ] as const
                ).map(([sort, label]) => (
                  <span key={sort}>
                    <SortHeader
                      label={label}
                      direction={view.sort === sort ? view.dir : null}
                      onSort={() =>
                        navigate(
                          href(nextSort(view, sort, SORT_DEFAULT_DIRS[sort])),
                        )
                      }
                    />
                  </span>
                ))}
                <span />
              </ColumnLabels>
              {rows.map(person => (
                <PersonRow
                  key={`${viewKey}|${person.userId}`}
                  busy={isPending}
                  isSelf={person.userId === currentUserId}
                  now={now}
                  onAction={handleAction}
                  onOpen={openPerson}
                  person={person}
                  selected={person.userId === selectedId}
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
            <PageButton
              as={Link}
              href={href({ page: result.page - 1 })}
              onClick={guardLink}
            >
              Previous
            </PageButton>
          ) : (
            <PageButton disabled type="button">
              Previous
            </PageButton>
          )}
          {result.page < result.pageCount ? (
            <PageButton
              as={Link}
              href={href({ page: result.page + 1 })}
              onClick={guardLink}
            >
              Next
            </PageButton>
          ) : (
            <PageButton disabled type="button">
              Next
            </PageButton>
          )}
        </Pagination>
      )}
      {inviting && (
        <InvitePanel
          busy={isPending}
          leaving={pendingLeave !== null}
          notice={notice?.personId === "invite" ? notice.text : null}
          onClose={closeInvite}
          onDirtyChange={onDirtyChange}
          onLeave={leave}
          onSend={sendInvites}
        />
      )}
      {panelPerson && !inviting && (
        <PersonPanel
          key={`${panelPerson.userId}|${opened.key}`}
          busy={isPending}
          initialConfirm={opened.confirm}
          isSelf={panelPerson.userId === currentUserId}
          leaving={pendingLeave !== null}
          notice={notice?.personId === panelPerson.userId ? notice.text : null}
          onAction={handleAction}
          onClose={closePanel}
          onDirtyChange={onDirtyChange}
          onLeave={leave}
          onSave={(changes, onSaved) =>
            saveDetails(panelPerson, changes, onSaved)
          }
          person={panelPerson}
        />
      )}
      <Toast onHold={holdToast} toast={toast} variant="atlas" />
    </Page>
  );
}

const Page = styled(Card)`
  gap: 20px;
  padding: 72px 60px 48px;
  border-top-left-radius: 0;
  border-top-right-radius: 0;
  color: ${COLORS.rdTextInk};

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
    color: ${COLORS.rdTextInk};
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
  border: 1px solid ${COLORS.rdBorderStrong};
  border-radius: 999px;
  background: ${COLORS.surface};
  box-shadow: 0 1px 1px rgba(23, 23, 28, 0.05);

  &:focus-within {
    border-color: ${COLORS.rdAccent};
  }

  input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: none;
    color: ${COLORS.rdTextInk};
    font: inherit;
    font-size: 14px;
    line-height: 20px;
    outline: none;
  }

  input::placeholder {
    color: ${COLORS.rdTextMuted};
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
  background: ${COLORS.rdAccentTint};
  color: ${COLORS.rdAccent};
  font-size: 13.5px;
  font-weight: 500;
  text-decoration: none;

  strong {
    font-weight: 600;
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const RemoveMark = styled.span`
  width: 12px;
  height: 12px;
  background: currentColor;
  mask: url(${CloseIcon.src}) center / contain no-repeat;
`;

const ClearAll = styled(Link)`
  color: ${COLORS.rdTextQuiet};
  font-size: 13.5px;
  font-weight: 500;
  text-decoration: none;

  &:hover {
    color: ${COLORS.rdTextInk};
  }
`;

const Tabs = styled(TabRow)`
  border-bottom-color: ${COLORS.rdBorder};
`;

const Tab = styled(TabButton)`
  border-bottom: 2px solid
    ${({ $selected }) => ($selected ? COLORS.rdAccent : "transparent")};
  color: ${({ $selected }) =>
    $selected ? COLORS.rdTextInk : COLORS.rdTextSecondary};
  text-decoration: none;

  &:hover {
    color: ${COLORS.rdTextInk};
  }
`;

const COUNT_TONES = {
  accent: { background: COLORS.rdAccentTint, color: COLORS.rdAccent },
  muted: { background: COLORS.rdTintNeutral, color: COLORS.rdTextMuted },
  neutral: { background: COLORS.rdTintNeutral, color: COLORS.rdTextBody },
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
  color: ${COLORS.rdTextInk};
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
  border-bottom: 1px solid ${COLORS.rdRowDivider};
  color: ${COLORS.rdTextFaint};
  font-size: 12.5px;
`;

const Empty = styled.p`
  padding: 24px 8px;
  border-top: 1px solid ${COLORS.rdRowDivider};
  color: ${COLORS.rdTextSubtle};
  font-size: 14px;
`;

const Pagination = styled.nav`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const Range = styled.p`
  flex: 1;
  color: ${COLORS.rdTextSecondary};
  font-size: 13px;
  line-height: 18px;
`;

const PageButton = styled(AtlasQuietButton)`
  height: 32px;
  text-decoration: none;
`;
