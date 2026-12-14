import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  json,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  vector,
} from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase/rls";
import { priorityOptions } from "../lib/library/pattern-filters";
import { sourceUrlKey } from "./source-url";

export const approvalStatuses = ["pending", "approved", "rejected"] as const;

export const savedGroups = pgTable(
  "saved_groups",
  {
    groupId: uuid("group_id").defaultRandom().primaryKey().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
    itemIds: uuid("item_ids"),
    description: text(),
    notes: text(),
    createdBy: uuid("created_by"),
  },
  table => [
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.userId],
      name: "saved_groups_created_by_fkey",
    }),
  ],
).enableRLS();

export const users = pgTable(
  "users",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    firstName: varchar("first_name").notNull(),
    lastName: varchar("last_name").notNull(),
    email: varchar("email"),
    phone: varchar("phone"),
    organization: varchar("organization"),
    role: varchar("role"),
    onboardingComplete: boolean("onboarding_complete").default(false).notNull(),
    isAdmin: boolean("is_admin").default(false).notNull(),
    approvalStatus: varchar("approval_status", { enum: approvalStatuses })
      .default("pending")
      .notNull(),
    approvalDecidedBy: uuid("approval_decided_by"),
    approvalDecidedAt: timestamp("approval_decided_at", {
      withTimezone: true,
      mode: "string",
    }),
    recentlyAccessed: json("recently_accessed"),
  },
  table => [
    check(
      "users_approval_status_check",
      sql`${table.approvalStatus} IN ('pending', 'approved', 'rejected')`,
    ),
    foreignKey({
      columns: [table.approvalDecidedBy],
      foreignColumns: [table.userId],
      name: "users_approval_decided_by_fkey",
    }).onDelete("set null"),
  ],
).enableRLS();

// App names map to the table names already deployed in Supabase.
export const patterns = pgTable(
  "trends",
  {
    patternId: uuid("trend_id").defaultRandom().primaryKey().notNull(),
    title: varchar().notNull(),
    emergedAt: timestamp("emerged_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
    signalStatus: varchar("signal_status"),
    evidenceStatus: varchar("evidence_status"),
    priority: varchar({ enum: priorityOptions }),
    itemIds: uuid("item_ids").array(),
    triggeredBy: uuid("triggered_by"),
    reviewedBy: uuid("reviewed_by"),
    description: text(),
    whySurfaced: text("why_surfaced"),
    visibility: varchar(),
    patternType: varchar("pattern_type"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  table => [
    check(
      "trends_priority_check",
      sql`${table.priority} IN ('High', 'Moderate', 'Low', 'Unassessed')`,
    ),
    foreignKey({
      columns: [table.reviewedBy],
      foreignColumns: [users.userId],
      name: "trends_reviewed_by_fkey",
    }),
    foreignKey({
      columns: [table.triggeredBy],
      foreignColumns: [users.userId],
      name: "trends_triggered_by_fkey",
    }),
  ],
).enableRLS();

export const patternMetrics = pgTable(
  "trend_metrics",
  {
    patternId: uuid("trend_id").defaultRandom().primaryKey().notNull(),
    metricName: varchar("metric_name").notNull(),
    metricValue: varchar("metric_value"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }),
  },
  table => [
    foreignKey({
      columns: [table.patternId],
      foreignColumns: [patterns.patternId],
      name: "trend_metrics_trend_id_fkey",
    }),
  ],
).enableRLS();

export const patternViews = pgTable(
  "pattern_views",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.userId, { onDelete: "cascade" }),
    patternId: uuid("trend_id")
      .notNull()
      .references(() => patterns.patternId, { onDelete: "cascade" }),
  },
  table => [
    primaryKey({ columns: [table.userId, table.patternId] }),
    index("pattern_views_trend_id_idx").on(table.patternId),
  ],
).enableRLS();

export const accidents = pgTable(
  "itel_items",
  {
    itemId: uuid("item_id").defaultRandom().primaryKey().notNull(),
    sourceId: uuid("source_id").defaultRandom().notNull(),
    sourceUrl: varchar("source_url"),
    // URLs of every article attached to the item, in the order they were added.
    // source_url keeps the first article's URL for existing frontend code.
    sourceUrls: text("source_urls")
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    uploadHash: varchar("upload_hash", { length: 64 }).unique(),
    uploadFilename: varchar("upload_filename"),
    adminOnly: boolean("admin_only").notNull().default(false),
    publishedAt: timestamp("published_at", {
      withTimezone: true,
      mode: "string",
    }),
    addedAt: timestamp("added_at", { withTimezone: true, mode: "string" }),
    editedAt: timestamp("edited_at", { withTimezone: true, mode: "string" }),
    archivedAt: timestamp("archived_at", {
      withTimezone: true,
      mode: "string",
    }),
    title: varchar(),
    tldr: text(),
    description: text(),
    // People, organizations, key dates, and identifiers used to match articles.
    identifyingFacts:
      jsonb("identifying_facts").$type<Record<string, unknown>>(),
    embeddings: json(),
    exploitationType: varchar("exploitation_type"),
    platform: varchar(),
    technology: varchar(),
    affectedPopulation: varchar("affected_population"),
    offenderTactic: varchar("offender_tactic"),
    geography: varchar(),
    intelType: varchar("intel_type"),
    zapRelevance: varchar("zap_relevance"),
  },
  table => [
    foreignKey({
      columns: [table.sourceId],
      foreignColumns: [sources.sourceId],
      name: "itel_items_source_id_fkey",
    }),
  ],
).enableRLS();

export const sources = pgTable(
  "sources",
  {
    sourceId: uuid("source_id").defaultRandom().primaryKey().notNull(),
    name: varchar().notNull(),
    tier: varchar(),
    type: varchar(),
    baseUrl: varchar("base_url"),
    isActive: boolean("is_active").default(true).notNull(),
    lastCrawledAt: timestamp("last_crawled_at", {
      withTimezone: true,
      mode: "string",
    }),
    lastCrawlSucceeded: boolean("last_crawl_succeeded"),
    addedAt: timestamp("added_at", { withTimezone: true, mode: "string" }),
    addedBy: uuid("added_by"),
    // How the daily job finds this source's articles. base_url stays the
    // site's public address; collection_url is its feed, sitemap or API.
    collectionMethod: varchar("collection_method", {
      enum: ["crawl", "feed", "sitemap", "api"],
    })
      .default("crawl")
      .notNull(),
    collectionUrl: text("collection_url"),
    collectionConfig: jsonb("collection_config")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    // summary_only: the source's pages are never fetched, only what its
    // feed or API announces.
    contentPolicy: varchar("content_policy", {
      enum: ["full_text", "summary_only"],
    })
      .default("full_text")
      .notNull(),
  },
  table => [
    foreignKey({
      columns: [table.addedBy],
      foreignColumns: [users.userId],
      name: "sources_added_by_fkey",
    }).onDelete("set null"),
    uniqueIndex("sources_url_key_unique").on(sourceUrlKey(table.baseUrl)),
    check(
      "sources_collection_method_check",
      sql`${table.collectionMethod} IN ('crawl', 'feed', 'sitemap', 'api')`,
    ),
    check(
      "sources_content_policy_check",
      sql`${table.contentPolicy} IN ('full_text', 'summary_only')`,
    ),
  ],
).enableRLS();

export const sourceCrawlRuns = pgTable(
  "source_crawl_runs",
  {
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.sourceId, { onDelete: "cascade" }),
    finishedAt: timestamp("finished_at", {
      withTimezone: true,
      mode: "string",
    }).notNull(),
    succeeded: boolean().notNull(),
  },
  table => [
    primaryKey({ columns: [table.sourceId, table.finishedAt] }),
    index("source_crawl_runs_finished_at_idx").on(table.finishedAt),
  ],
).enableRLS();

export const itemLocations = pgTable(
  "item_locations",
  {
    id: uuid().defaultRandom().primaryKey(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => accidents.itemId, { onDelete: "cascade" }),
    rawExtracted: jsonb("raw_extracted")
      .$type<Record<string, unknown>>()
      .notNull(),
    countryCode: text("country_code"),
    stateCode: text("state_code"),
    countyFips: text("county_fips"),
    countyName: text("county_name"),
    city: text(),
    regions: text()
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    resolutionStatus: text("resolution_status").notNull(),
  },
  table => [
    index("item_locations_item_id_idx").on(table.itemId),
    index("item_locations_country_state_idx").on(
      table.countryCode,
      table.stateCode,
    ),
    index("item_locations_county_fips_idx").on(table.countyFips),
    index("item_locations_city_idx").on(table.stateCode, table.city),
    check(
      "item_locations_status_check",
      sql`${table.resolutionStatus} IN ('resolved', 'partial', 'ambiguous', 'unmatched', 'conflict')`,
    ),
    check(
      "item_locations_country_code_check",
      sql`${table.countryCode} ~ '^[A-Z]{2}$'`,
    ),
    check(
      "item_locations_state_code_check",
      sql`${table.stateCode} ~ '^[A-Z]{2}$'`,
    ),
    check(
      "item_locations_county_fips_check",
      sql`${table.countyFips} ~ '^[0-9]{5}$'`,
    ),
  ],
).enableRLS();

export const processedPages = pgTable(
  "processed_pages",
  {
    sourceUrl: text("source_url").primaryKey(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    assessmentKey: varchar("assessment_key", { length: 64 }).notNull(),
    relevance: varchar("relevance", {
      enum: ["relevant", "irrelevant"],
    }).notNull(),
    relevanceReason: text("relevance_reason").notNull(),
    processedAt: timestamp("processed_at", {
      withTimezone: true,
      mode: "string",
    })
      .defaultNow()
      .notNull(),
  },
  table => [
    check(
      "processed_pages_relevance_check",
      sql`${table.relevance} IN ('relevant', 'irrelevant')`,
    ),
  ],
).enableRLS();

export const itemArticleMatchStatuses = [
  "new_item",
  "source_updated",
  "duplicate_content",
  "matched",
  "pending_review",
  "superseded",
] as const;

// One row per distinct (URL, content) version of an ingested article. Rows with
// a null item_id are awaiting review and are not attached to an item yet.
export const itemArticles = pgTable(
  "item_articles",
  {
    articleId: uuid("article_id").defaultRandom().primaryKey(),
    itemId: uuid("item_id").references(() => accidents.itemId, {
      onDelete: "cascade",
    }),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.sourceId),
    url: text().notNull(),
    urlKey: text("url_key").notNull(),
    contentHash: text("content_hash").notNull(),
    title: text(),
    author: text(),
    publishedAt: timestamp("published_at", {
      withTimezone: true,
      mode: "string",
    }),
    articleText: text("article_text").notNull(),
    extraction: jsonb().$type<Record<string, unknown>>(),
    matchStatus: text("match_status", {
      enum: itemArticleMatchStatuses,
    }).notNull(),
    matchReasoning: text("match_reasoning"),
    // List of matched intel items and their scores
    matchCandidates: jsonb("match_candidates").$type<unknown[]>(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  table => [
    uniqueIndex("item_articles_url_key_content_hash_unique").on(
      table.urlKey,
      table.contentHash,
    ),
    index("item_articles_content_hash_idx").on(table.contentHash),
    index("item_articles_item_id_idx").on(table.itemId),
    check(
      "item_articles_match_status_check",
      sql`${table.matchStatus} IN ('new_item', 'source_updated', 'duplicate_content', 'matched', 'pending_review', 'superseded')`,
    ),
    check(
      "item_articles_content_hash_check",
      sql`${table.contentHash} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
).enableRLS();

export const itemEmbeddingKinds = ["title", "summary", "facts"] as const;

export const itemEmbeddings = pgTable(
  "item_embeddings",
  {
    itemId: uuid("item_id")
      .notNull()
      .references(() => accidents.itemId, { onDelete: "cascade" }),
    kind: text({ enum: itemEmbeddingKinds }).notNull(),
    content: text().notNull(),
    embedding: vector({ dimensions: 1536 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  table => [
    primaryKey({ columns: [table.itemId, table.kind] }),
    index("item_embeddings_embedding_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops"),
    ),
    check(
      "item_embeddings_kind_check",
      sql`${table.kind} IN ('title', 'summary', 'facts')`,
    ),
  ],
).enableRLS();
