"use client";

import type { RecentItem } from "@/db/queries/recently-accessed";
import { useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import ClockIcon from "@/assets/icons/clock.svg";
import styles from "./home.module.css";
import HomeIcon from "./HomeIcon";

const subscribe = () => () => {};

function VisitDate({ value, today }: { value: string; today: string }) {
  const label = useSyncExternalStore(
    subscribe,
    () => {
      const date = new Date(value);
      const now = new Date(today);
      if (date.toDateString() === now.toDateString()) return "Today";
      now.setDate(now.getDate() - 1);
      if (date.toDateString() === now.toDateString()) return "Yesterday";
      return date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
      });
    },
    () => "",
  );
  return <time dateTime={value}>{label}</time>;
}

export function EmptyState({
  title,
  detail,
}: {
  title: string;
  detail?: string;
}) {
  return (
    <div className={styles.empty}>
      <p>{title}</p>
      {detail && <p className={styles.meta}>{detail}</p>}
    </div>
  );
}

export default function RecentlyAccessed({
  items,
  today,
}: {
  items: RecentItem[];
  today: string;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className={styles.panel} aria-labelledby="recent-title">
      <div className={styles.panelHeader}>
        <h2 id="recent-title">
          <Image src={ClockIcon} alt="" width={16} height={16} /> Jump back in
        </h2>
        {items.length > 4 && (
          <button
            type="button"
            className={styles.panelLink}
            aria-controls="recent-items"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Show less" : "View all"}
          </button>
        )}
      </div>
      {items.length ? (
        <ul className={styles.recentList} id="recent-items">
          {items.slice(0, expanded ? items.length : 4).map(item => (
            <li key={`${item.kind}:${item.id}`}>
              <Link
                className={styles.recentLink}
                href={
                  item.kind === "pattern"
                    ? `/library?pattern=${item.id}`
                    : `/accidents/${item.id}`
                }
              >
                <HomeIcon
                  name={item.kind === "pattern" ? "pattern" : "incident"}
                />
                <span className={styles.recentLabel}>
                  <span>{item.title}</span>
                  <span className={styles.meta}>
                    {item.kind === "pattern" ? "Pattern" : "Incident"}
                  </span>
                </span>
                {item.openedAt && (
                  <VisitDate value={item.openedAt} today={today} />
                )}
                <HomeIcon name="chevron" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title="Nothing here yet"
          detail="Patterns and incidents you open will show up here."
        />
      )}
    </section>
  );
}
