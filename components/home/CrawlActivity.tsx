import type { CrawlDay } from "@/db/queries/crawl-history";
import type { CrawlSummary } from "./crawl-activity";
import Link from "next/link";
import { formatTimeAgo } from "@/app/(authenticated)/(approved)/admin/sources/view";
import LocalDate from "@/components/LocalDate";
import styles from "./home.module.css";
import HomeIcon from "./HomeIcon";

function SourceList({
  sources,
  isAdmin,
}: {
  sources: CrawlSummary["needsAttention"];
  isAdmin: boolean;
}) {
  return (
    <ul>
      {sources.map(source => (
        <li key={source.id}>
          <span
            aria-hidden="true"
            className={styles.crawlDot}
            data-status={source.status}
          />
          {isAdmin ? (
            <Link
              href={`/admin/sources?tab=needs-attention&q=${encodeURIComponent(source.name)}`}
            >
              {source.name}
            </Link>
          ) : (
            <span>{source.name}</span>
          )}
          <span className={styles.meta}>{source.label}</span>
        </li>
      ))}
    </ul>
  );
}

const utcDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function CrawlHistory({ days }: { days: CrawlDay[] }) {
  if (!days.length) return null;

  return (
    <figure
      className={styles.crawlHistory}
      aria-label={`Crawl outcomes over the last ${days.length} days`}
    >
      <ol className={styles.crawlStrip} role="list">
        {days.map(({ day, runs, failures }) => {
          const status =
            runs === 0
              ? "unrecorded"
              : failures === 0
                ? "healthy"
                : failures === runs
                  ? "errors"
                  : "mixed";
          const date = utcDate.format(new Date(day));
          const label = runs
            ? `${date}: ${runs - failures} succeeded, ${failures} failed`
            : `${date}: No runs recorded`;
          return (
            <li key={day} data-status={status} title={label}>
              <span className={styles.crawlDayLabel}>{label}</span>
            </li>
          );
        })}
      </ol>
      <figcaption className={styles.crawlStripLabel}>
        <time dateTime={days[0].day}>
          {utcDate.format(new Date(days[0].day))}
        </time>
        <span>Today (UTC)</span>
      </figcaption>
    </figure>
  );
}

export default function CrawlActivity({
  crawl,
  today,
  isAdmin,
}: {
  crawl: CrawlSummary;
  today: string;
  isAdmin: boolean;
}) {
  const { active, paused, latest, needsAttention, history } = crawl;
  const timeAgo = latest && formatTimeAgo(latest, Date.parse(today));
  const healthy = active - needsAttention.length;

  return (
    <section
      className={styles.panel}
      id="crawl-activity"
      aria-labelledby="crawl-activity-title"
    >
      <div className={styles.panelHeader}>
        <h2 id="crawl-activity-title">
          <HomeIcon name="globe" />
          {isAdmin ? (
            <Link className={styles.panelTitleLink} href="/admin/sources">
              Crawl health
            </Link>
          ) : (
            "Crawl health"
          )}
        </h2>
        <div className={styles.crawlActions}>
          {latest && (
            <span className={styles.meta}>
              Last crawl{" "}
              <time dateTime={latest}>
                {timeAgo?.toLowerCase() ?? (
                  <LocalDate
                    value={latest}
                    locale="en-GB"
                    options={{ day: "numeric", month: "short" }}
                  />
                )}
              </time>
            </span>
          )}
          {isAdmin && (
            <Link className={styles.panelLink} href="/admin/sources">
              Manage sources
            </Link>
          )}
        </div>
      </div>
      <div className={styles.crawlContent}>
        {active > 0 ? (
          <p className={styles.crawlTotal}>
            <strong>
              {healthy} of {active}
            </strong>
            <span className={styles.meta}>
              {active === 1 ? "source" : "sources"} healthy
              {paused > 0 && `, ${paused} paused`}
            </span>
          </p>
        ) : (
          <p className={styles.meta}>
            No active sources{paused > 0 && ` · ${paused} paused`}
          </p>
        )}
        <CrawlHistory days={history} />
        {needsAttention.length > 0 && (
          <div className={styles.issues}>
            <h3>Needs a look</h3>
            <SourceList
              sources={needsAttention.slice(0, 2)}
              isAdmin={isAdmin}
            />
            {needsAttention.length > 2 && (
              <details>
                <summary>Show {needsAttention.length - 2} more</summary>
                <SourceList
                  sources={needsAttention.slice(2)}
                  isAdmin={isAdmin}
                />
              </details>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
