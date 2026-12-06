import type { LatestPattern } from "@/db/queries/patterns";
import Link from "next/link";
import styles from "./home.module.css";
import HomeIcon from "./HomeIcon";
import { EmptyState } from "./RecentlyAccessed";

export type Activity = {
  patterns: LatestPattern[];
  total: number;
  since: string | null;
  through: string;
};

export default function NewPatterns({
  activity,
  failed,
}: {
  activity: Activity | null;
  failed: boolean;
}) {
  const newCount = activity?.total ?? 0;
  const filters = new URLSearchParams();
  if (activity) {
    filters.set("through", activity.through);
    if (activity.since) filters.set("since", activity.since);
  }
  const allPatternsHref = `/library?${filters}`;

  return (
    <section
      className={`${styles.panel} ${styles.patternsPanel}`}
      id="new-patterns"
      aria-labelledby="new-patterns-title"
    >
      <div className={styles.panelHeader}>
        <h2 id="new-patterns-title">
          <HomeIcon name="pattern" /> New patterns
          {newCount > 0 && <span className={styles.count}>{newCount}</span>}
        </h2>
        {newCount > 0 && (
          <Link className={styles.panelLink} href={allPatternsHref}>
            View all
          </Link>
        )}
      </div>
      {activity?.patterns.length ? (
        <ul className={styles.patternGrid}>
          {activity.patterns.map(pattern => (
            <li key={pattern.patternId}>
              <Link
                className={styles.patternCard}
                href={`/library?pattern=${pattern.patternId}`}
              >
                {pattern.priority ? (
                  <span
                    className={styles.evidence}
                    data-priority={pattern.priority}
                  >
                    {pattern.priority}
                  </span>
                ) : pattern.evidence ? (
                  <span className={styles.evidence}>{pattern.evidence}</span>
                ) : null}
                <span className={styles.patternTitle}>{pattern.title}</span>
                <span className={styles.meta}>
                  {pattern.itemCount}{" "}
                  {pattern.itemCount === 1 ? "incident" : "incidents"}
                  {pattern.newItemCount > 0 && `, ${pattern.newItemCount} new`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className={styles.patternEmpty}>
          {failed ? (
            <EmptyState
              title="New patterns are unavailable"
              detail="Reload the page to try again."
            />
          ) : activity ? (
            <EmptyState
              title="No new patterns"
              detail="New patterns show up here as soon as they are detected."
            />
          ) : (
            <EmptyState title="Loading new patterns…" />
          )}
        </div>
      )}
    </section>
  );
}
