import { relations } from "drizzle-orm/relations";
import {
  accidents,
  itemLocations,
  patternMetrics,
  patterns,
  savedGroups,
  sources,
  users,
} from "./schema";

export const savedGroupsRelations = relations(savedGroups, ({ one }) => ({
  user: one(users, {
    fields: [savedGroups.createdBy],
    references: [users.userId],
  }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  savedGroups: many(savedGroups),
  patterns_reviewedBy: many(patterns, {
    relationName: "patterns_reviewedBy_users_userId",
  }),
  patterns_triggeredBy: many(patterns, {
    relationName: "patterns_triggeredBy_users_userId",
  }),
}));

export const patternsRelations = relations(patterns, ({ one, many }) => ({
  user_reviewedBy: one(users, {
    fields: [patterns.reviewedBy],
    references: [users.userId],
    relationName: "patterns_reviewedBy_users_userId",
  }),
  user_triggeredBy: one(users, {
    fields: [patterns.triggeredBy],
    references: [users.userId],
    relationName: "patterns_triggeredBy_users_userId",
  }),
  patternMetrics: many(patternMetrics),
}));

export const patternMetricsRelations = relations(patternMetrics, ({ one }) => ({
  pattern: one(patterns, {
    fields: [patternMetrics.patternId],
    references: [patterns.patternId],
  }),
}));

export const accidentsRelations = relations(accidents, ({ one, many }) => ({
  locations: many(itemLocations),
  source: one(sources, {
    fields: [accidents.sourceId],
    references: [sources.sourceId],
  }),
}));

export const sourcesRelations = relations(sources, ({ many }) => ({
  accidents: many(accidents),
}));

export const itemLocationsRelations = relations(itemLocations, ({ one }) => ({
  item: one(accidents, {
    fields: [itemLocations.itemId],
    references: [accidents.itemId],
  }),
}));
