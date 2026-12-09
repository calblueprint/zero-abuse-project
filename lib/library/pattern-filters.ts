export type PatternPriority = (typeof priorityOptions)[number];
export type PatternReviewStatus = "Needs review" | "Confirmed";
export type PatternEvidence = (typeof evidenceOptions)[number];
export type PatternReview = (typeof reviewOptions)[number];

export interface EmergingPattern {
  id: string;
  title: string;
  description: string;
  surfacedAt: string | null;
  supportingItemCount: number;
  sourceCount: number;
  priority: PatternPriority;
  reviewStatus: PatternReviewStatus;
  review: PatternReview;
  saved: boolean;
  archived: boolean;
  evidence: PatternEvidence;
  topic: string;
  platforms: string[];
  populations: string[];
}

export const priorityOptions = [
  "High",
  "Moderate",
  "Low",
  "Unassessed",
] as const;
export const evidenceOptions = [
  "Corroborated",
  "Single source",
  "Needs corroboration",
  "Contradictory",
] as const;
export const reviewOptions = [
  "Awaiting review",
  "AI suggested",
  "Reviewed",
  "Flagged",
] as const;
export function patternSearchValues(pattern: EmergingPattern) {
  return [
    pattern.title,
    pattern.description,
    pattern.topic,
    ...pattern.platforms,
    ...pattern.populations,
  ];
}

export function matchesPatternSearch(pattern: EmergingPattern, search: string) {
  const query = search.trim().toLowerCase();
  return patternSearchValues(pattern).some(value =>
    value.toLowerCase().includes(query),
  );
}
