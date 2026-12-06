import type { SearchParams } from "@/lib/validation/search-params";
import { validateEmail } from "@/lib/validation/email";
import { getAllowedValues, getValues } from "@/lib/validation/search-params";

export type PersonRecord = {
  userId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  organization: string | null;
  role: string | null;
  isAdmin: boolean;
  approvalStatus: "pending" | "approved" | "rejected";
  // ISO string from auth.users.created_at: sign-up (or invite) time.
  joinedAt: string | null;
  // ISO string: when access was last decided (approved, declined or revoked).
  decidedAt: string | null;
  // Set for people an admin invited; they're "Invited" until onboarding.
  invitedAt: string | null;
  onboardingComplete: boolean;
};

export const ACCESS_STATUSES = [
  "admin",
  "member",
  "pending",
  "invited",
  "revoked",
] as const;

export type AccessStatus = (typeof ACCESS_STATUSES)[number];

export const ACCESS_LABELS: Record<AccessStatus, string> = {
  admin: "Admin",
  member: "Member",
  pending: "Pending",
  invited: "Invited",
  revoked: "Revoked",
};

export const PEOPLE_TABS = ["all", "requests", "admins", "revoked"] as const;

export type PeopleTab = (typeof PEOPLE_TABS)[number];

export const PEOPLE_SORTS = ["name", "joined"] as const;

export type PeopleSort = (typeof PEOPLE_SORTS)[number];

export const SORT_LABELS: Record<PeopleSort, string> = {
  name: "Name",
  joined: "Date joined",
};

export const PAGE_SIZE = 25;

export const DATE_LABELS: Record<PeopleTab, string> = {
  all: "Date joined",
  requests: "Asked",
  admins: "Date joined",
  revoked: "Date revoked",
};

// The date a tab's date column shows for a person.
export function rowDate(person: PersonRecord, tab: PeopleTab): string | null {
  return tab === "revoked" ? person.decidedAt : person.joinedAt;
}

export type PeopleView = {
  tab: PeopleTab;
  q: string;
  access: AccessStatus[];
  sort: PeopleSort;
  page: number;
};

const DEFAULT_TAB: PeopleTab = "all";
const DEFAULT_SORT: PeopleSort = "name";

export const PEOPLE_NOTICES = {
  "already-reviewed": "That request has already been reviewed.",
  "invalid-user": "The selected person is invalid.",
  "last-admin": "The last admin can't be removed.",
  "self-change": "You can't change your own access here.",
  "user-changed": "That person's access has changed. Please try again.",
  "invalid-details": "Organization or role is too long.",
  "invalid-access": "That access level isn't valid.",
  "not-invited": "That invite was already accepted or cancelled.",
  "invite-failed": "The invite couldn't be sent. Please try again.",
  "cancel-failed": "The invite couldn't be cancelled. Please try again.",
} as const;

export type PeopleNotice = keyof typeof PEOPLE_NOTICES;

// decidedAt: the decision's timestamp, so Undo can target exactly that one.
export type ActionResult =
  { ok: true; decidedAt?: string } | { ok: false; notice: PeopleNotice };

export function accessStatus(person: PersonRecord): AccessStatus {
  if (person.approvalStatus === "rejected") return "revoked";
  if (person.invitedAt && !person.onboardingComplete) return "invited";
  if (person.approvalStatus === "pending") return "pending";
  return person.isAdmin ? "admin" : "member";
}

export function fullName(person: PersonRecord): string {
  return `${person.firstName} ${person.lastName}`.trim();
}

export function displayName(person: PersonRecord): string {
  return fullName(person) || person.email || "Unnamed person";
}

export function parsePeopleView(params: SearchParams): PeopleView {
  const page = Number.parseInt(getValues(params, "page")[0] ?? "", 10);

  return {
    tab: getAllowedValues(params, "tab", PEOPLE_TABS)[0] ?? DEFAULT_TAB,
    q: getValues(params, "q")[0] ?? "",
    // Accepts both ?access=admin,member and repeated ?access= params.
    access: ACCESS_STATUSES.filter(status =>
      getValues(params, "access")
        .flatMap(value => value.split(",").map(item => item.trim()))
        .includes(status),
    ),
    sort: getAllowedValues(params, "sort", PEOPLE_SORTS)[0] ?? DEFAULT_SORT,
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

// "?…" for the view with the patch applied, or "" when everything is default.
// Changing anything but the page goes back to the first page.
export function peopleQuery(
  view: PeopleView,
  patch: Partial<PeopleView> = {},
): string {
  const next = { ...view, ...patch };
  if (!("page" in patch)) next.page = 1;

  const params = new URLSearchParams();
  const q = next.q.trim();

  if (next.tab !== DEFAULT_TAB) params.set("tab", next.tab);
  if (q) params.set("q", q);
  if (next.access.length) params.set("access", next.access.join(","));
  if (next.sort !== DEFAULT_SORT) params.set("sort", next.sort);
  if (next.page > 1) params.set("page", String(next.page));

  const query = params.toString();
  return query ? `?${query}` : "";
}

const matchesTab: Record<PeopleTab, (status: AccessStatus) => boolean> = {
  all: () => true,
  requests: status => status === "pending",
  admins: status => status === "admin",
  revoked: status => status === "revoked",
};

// A fixed locale, so the server render and the browser agree on the order.
// By the name shown, so invites without a name yet sort by their email.
const byName = (a: PersonRecord, b: PersonRecord) =>
  displayName(a).localeCompare(displayName(b), "en", {
    sensitivity: "base",
  }) || (a.email ?? "").localeCompare(b.email ?? "", "en");

// Newest first; missing dates last.
const byJoinedDesc = (a: PersonRecord, b: PersonRecord) => {
  const aTime = a.joinedAt ? Date.parse(a.joinedAt) : -Infinity;
  const bTime = b.joinedAt ? Date.parse(b.joinedAt) : -Infinity;
  return bTime - aTime || byName(a, b);
};

const comparators: Record<
  PeopleSort,
  (a: PersonRecord, b: PersonRecord) => number
> = {
  name: byName,
  joined: byJoinedDesc,
};

function matchesQuery(person: PersonRecord, query: string) {
  if (!query) return true;

  return [person.firstName, person.lastName, person.email, person.organization]
    .filter((value): value is string => Boolean(value))
    .join(" ")
    .toLocaleLowerCase()
    .includes(query);
}

/**
 * Tab counts and the requests banner use everyone; the rows follow the tab,
 * search and access filters, then the sort and page.
 */
export function applyPeopleView(people: PersonRecord[], view: PeopleView) {
  const query = view.q.trim().toLocaleLowerCase();
  const tabCounts: Record<PeopleTab, number> = {
    all: 0,
    requests: 0,
    admins: 0,
    revoked: 0,
  };
  const accessCounts: Record<AccessStatus, number> = {
    admin: 0,
    member: 0,
    pending: 0,
    invited: 0,
    revoked: 0,
  };

  const matches = people.filter(person => {
    const status = accessStatus(person);

    accessCounts[status] += 1;
    PEOPLE_TABS.forEach(tab => {
      if (matchesTab[tab](status)) tabCounts[tab] += 1;
    });

    return (
      matchesTab[view.tab](status) &&
      (!view.access.length || view.access.includes(status)) &&
      matchesQuery(person, query)
    );
  });

  const sorted = matches.sort(comparators[view.sort]);
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const page = Math.min(view.page, pageCount);
  const start = (page - 1) * PAGE_SIZE;
  const rows = sorted.slice(start, start + PAGE_SIZE);
  const requests = people
    .filter(person => person.approvalStatus === "pending")
    .sort(byJoinedDesc);

  return {
    rows,
    total: sorted.length,
    // "7 of 27": the last row shown on this page, of every match.
    shownThrough: start + rows.length,
    page,
    pageCount,
    tabCounts,
    accessCounts,
    requests,
  };
}

export type PeopleResult = ReturnType<typeof applyPeopleView>;

// Day, short month and year in UTC on both server and browser, so hydration
// matches. en-US parts, since en-GB writes September as "Sept".
function dateParts(iso: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(item => item.type === type)?.value ?? "";

  return { day: part("day"), month: part("month"), year: part("year") };
}

// "24 Oct", with the year when it isn't the current one.
export function formatShortDate(iso: string, nowIso: string): string {
  const { day, month, year } = dateParts(iso);
  const sameYear = String(new Date(nowIso).getUTCFullYear()) === year;

  return `${day} ${month}${sameYear ? "" : ` ${year}`}`;
}

// "14 Aug 2026", for the person panel.
export function formatLongDate(iso: string): string {
  const { day, month, year } = dateParts(iso);
  return `${day} ${month} ${year}`;
}

export type DetailsDraft = {
  organization: string;
  role: string;
  access: "admin" | "member";
};

export type DetailsChanges = Partial<DetailsDraft>;

export function detailsDraft(person: PersonRecord): DetailsDraft {
  return {
    organization: person.organization ?? "",
    role: person.role ?? "",
    access: person.isAdmin ? "admin" : "member",
  };
}

// Only what the admin changed since editing started, trimmed. Compared with
// the starting draft, not the latest record, so a refresh mid-edit (another
// admin's change) never turns untouched fields into overwrites.
export function detailsChanges(
  saved: DetailsDraft,
  draft: DetailsDraft,
): DetailsChanges {
  const changes: DetailsChanges = {};

  if (draft.organization.trim() !== saved.organization) {
    changes.organization = draft.organization.trim();
  }
  if (draft.role.trim() !== saved.role) {
    changes.role = draft.role.trim();
  }
  if (draft.access !== saved.access) {
    changes.access = draft.access;
  }

  return changes;
}

export const MAX_INVITES = 20;
export const INVITE_MESSAGE_LIMIT = 500;

// "a@x.org, b@y.org c@z.org" → unique, lowercased addresses, plus the
// pieces that aren't valid emails.
export function parseInviteEmails(input: string) {
  const emails: string[] = [];
  const invalid: string[] = [];

  for (const piece of input.split(/[\s,;]+/)) {
    const email = piece.trim().toLowerCase();
    if (!email || emails.includes(email) || invalid.includes(email)) continue;
    (validateEmail(email) ? invalid : emails).push(email);
  }

  return { emails, invalid };
}

export const AVATAR_TINTS = [
  "#E9D5FF",
  "#BFDBFE",
  "#FBCFE8",
  "#BBF7D0",
  "#FED7AA",
  "#C7D2FE",
  "#FDE68A",
] as const;

// The same person always gets the same color.
export function avatarTint(userId: string): string {
  let hash = 0;

  for (const char of userId) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }

  return AVATAR_TINTS[hash % AVATAR_TINTS.length];
}
