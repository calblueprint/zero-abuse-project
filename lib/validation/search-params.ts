export type SearchParams = {
  [key: string]: string | string[] | undefined;
};

// Trimmed, non-empty, de-duplicated values for a repeatable query param.
export const getValues = (params: SearchParams, key: string) => {
  const value = params[key];
  const values = Array.isArray(value) ? value : value ? [value] : [];

  return [...new Set(values.map(item => item.trim()).filter(Boolean))];
};

export const getAllowedValues = <T extends string>(
  params: SearchParams,
  key: string,
  allowedValues: readonly T[],
): T[] => {
  const allowed = new Set<string>(allowedValues);
  return getValues(params, key).filter((value): value is T =>
    allowed.has(value),
  );
};

// The same shape as a page's searchParams prop, from useSearchParams().
export const toSearchParams = (params: URLSearchParams): SearchParams =>
  Object.fromEntries(
    [...new Set(params.keys())].map(key => [key, params.getAll(key)]),
  );

export const SORT_DIRECTIONS = ["asc", "desc"] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

// Clicking the sorted column reverses it; another column starts in its own
// natural order.
export const nextSort = <Sort extends string>(
  current: { sort: Sort; dir: SortDirection },
  sort: Sort,
  defaultDir: SortDirection,
): { sort: Sort; dir: SortDirection } => ({
  sort,
  dir:
    current.sort !== sort ? defaultDir : current.dir === "asc" ? "desc" : "asc",
});
