"use client";

import type { RecentItem } from "@/db/queries/recently-accessed";
import type { CrawlSummary } from "@/db/queries/sources";
import type { FormEvent } from "react";
import type { Activity } from "./NewPatterns";
import { useEffect, useRef, useState } from "react";
import Form from "next/form";
import Image from "next/image";
import Link from "next/link";
import SearchIcon from "@/assets/icons/search.svg";
import { Card } from "@/components/AppShell";
import LocalDate from "@/components/LocalDate";
import SidebarIcon from "@/components/SidebarIcon";
import CrawlActivity from "./CrawlActivity";
import styles from "./home.module.css";
import HomeIcon from "./HomeIcon";
import NewPatterns from "./NewPatterns";
import RecentlyAccessed, { EmptyState } from "./RecentlyAccessed";

type Result = { id: string; title: string };
type SearchResults = {
  query: string;
  patterns: Result[];
  accidents: Result[];
  sources: Result[];
};

type HomeViewProps = {
  firstName: string;
  isAdmin: boolean;
  today: string;
  recent: RecentItem[];
  crawl: CrawlSummary;
  pendingApprovals: number;
  search: SearchResults | null;
};

const patternHref = (id: string) => `/library?pattern=${id}`;
const accidentHref = (id: string) => `/accidents/${id}`;

function SearchBox({ query }: { query: string }) {
  function validateSearch(event: FormEvent<HTMLFormElement>) {
    const input = event.currentTarget.elements.namedItem("q");
    if (!(input instanceof HTMLInputElement)) return;
    input.value = input.value.trim();
    if (!input.value && !query) event.preventDefault();
  }

  return (
    <Form
      action="/"
      className={styles.search}
      onSubmit={validateSearch}
      role="search"
    >
      <button type="submit" aria-label="Search">
        <Image src={SearchIcon} alt="" width={18} height={18} />
      </button>
      <input
        type="search"
        name="q"
        defaultValue={query}
        maxLength={200}
        aria-label="Search patterns, incidents and sources"
        placeholder="Search patterns, incidents and sources"
      />
    </Form>
  );
}

export default function HomeView({
  firstName,
  isAdmin,
  today,
  recent,
  crawl,
  pendingApprovals,
  search,
}: HomeViewProps) {
  return (
    <Card className={styles.surface}>
      <div className={styles.content}>
        {search ? (
          <>
            <header className={styles.header}>
              <Link href="/" className={styles.backLink}>
                Back to home
              </Link>
              <h1>Search results</h1>
            </header>
            <SearchBox key={search.query} query={search.query} />
            <Results search={search} isAdmin={isAdmin} />
          </>
        ) : (
          <Dashboard
            firstName={firstName}
            today={today}
            recent={recent}
            crawl={crawl}
            pendingApprovals={pendingApprovals}
            isAdmin={isAdmin}
          />
        )}
      </div>
    </Card>
  );
}

function Dashboard({
  firstName,
  today,
  recent,
  crawl,
  pendingApprovals,
  isAdmin,
}: Pick<
  HomeViewProps,
  "firstName" | "today" | "recent" | "crawl" | "pendingApprovals" | "isAdmin"
>) {
  const [activity, setActivity] = useState<Activity | null>(null);
  const [failed, setFailed] = useState(false);
  const request = useRef<Promise<Activity> | null>(null);

  useEffect(() => {
    let active = true;
    request.current ??= fetch("/home/activity", { method: "POST" }).then(
      response => {
        if (!response.ok) throw new Error("Could not load new patterns");
        return response.json() as Promise<Activity>;
      },
    );
    void request.current.then(
      result => {
        if (active) setActivity(result);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const newCount = activity?.total ?? 0;
  const sourcesNeedingAttention = crawl.needsAttention.length;
  const hasUpdates =
    newCount > 0 || sourcesNeedingAttention > 0 || pendingApprovals > 0;
  const returning = Boolean(activity?.since || recent.length);

  return (
    <>
      <header className={styles.header}>
        <p className={styles.date}>
          <LocalDate
            value={today}
            locale="en-US"
            options={{ weekday: "long", month: "long", day: "numeric" }}
          />
        </p>
        <h1>
          {returning ? "Welcome back" : "Welcome"}
          {firstName.trim() ? `, ${firstName.trim()}` : ""}
        </h1>
        <p className={styles.summary} aria-live="polite">
          {newCount > 0 && (
            <span>
              <a className={styles.patternChip} href="#new-patterns">
                <HomeIcon name="pattern" /> {newCount} new{" "}
                {newCount === 1 ? "pattern" : "patterns"}
              </a>
              {activity?.since ? " since your last visit." : "."}
            </span>
          )}
          {sourcesNeedingAttention > 0 && (
            <span>
              <Link
                className={styles.sourceChip}
                href={
                  isAdmin
                    ? "/admin/sources?tab=needs-attention"
                    : "#crawl-activity"
                }
              >
                <HomeIcon name="alert" /> {sourcesNeedingAttention}{" "}
                {sourcesNeedingAttention === 1 ? "source" : "sources"}
              </Link>
              {sourcesNeedingAttention === 1 ? " needs" : " need"} a look.
            </span>
          )}
          {pendingApprovals > 0 && (
            <span>
              <Link className={styles.patternChip} href="/admin/users">
                <SidebarIcon name="people" size={16} /> {pendingApprovals}{" "}
                {pendingApprovals === 1 ? "person" : "people"}
              </Link>
              {pendingApprovals === 1 ? " is" : " are"} waiting for your
              approval.
            </span>
          )}
          {!hasUpdates && activity && "You are all caught up"}
          {!hasUpdates && failed && "Couldn’t check for new patterns."}
        </p>
      </header>
      <SearchBox query="" />
      <div className={styles.dashboardGrid}>
        <RecentlyAccessed items={recent} today={today} />
        <CrawlActivity crawl={crawl} today={today} isAdmin={isAdmin} />
        <NewPatterns activity={activity} failed={failed} />
      </div>
    </>
  );
}

function Results({
  search,
  isAdmin,
}: {
  search: SearchResults;
  isAdmin: boolean;
}) {
  const query = encodeURIComponent(search.query);
  const groups = [
    {
      title: "Patterns",
      kind: "pattern" as const,
      rows: search.patterns,
      href: patternHref,
      all: `/library?q=${query}`,
    },
    {
      title: "Incidents",
      kind: "incident" as const,
      rows: search.accidents,
      href: accidentHref,
      all: `/library?view=items&q=${query}`,
    },
    {
      title: "Sources",
      kind: "globe" as const,
      rows: search.sources,
      href: (id: string) => `/library?view=items&sourceId=${id}`,
      all: isAdmin ? `/admin/sources?q=${query}` : null,
    },
  ];

  return (
    <div className={styles.results}>
      {groups.map(group => (
        <section
          className={styles.panel}
          key={group.kind}
          aria-labelledby={`results-${group.kind}`}
        >
          <div className={styles.panelHeader}>
            <h2 id={`results-${group.kind}`}>
              <HomeIcon name={group.kind} /> {group.title}
            </h2>
            {group.all && group.rows.length > 5 && (
              <Link className={styles.panelLink} href={group.all}>
                View all
              </Link>
            )}
          </div>
          {group.rows.length ? (
            <ul className={styles.resultList}>
              {(group.all ? group.rows.slice(0, 5) : group.rows).map(result => (
                <li key={result.id}>
                  <Link
                    className={styles.resultLink}
                    href={group.href(result.id)}
                  >
                    <span>{result.title}</span>
                    <HomeIcon name="chevron" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={`No matching ${group.title.toLowerCase()}`} />
          )}
        </section>
      ))}
    </div>
  );
}
