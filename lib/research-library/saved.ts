/** What a saved, grouped or archived research library item can be. */
export const libraryItemTypes = ["pattern", "incident"] as const;
export type ItemType = (typeof libraryItemTypes)[number];
export type ItemRef = { type: ItemType; id: string };

/** Group colors, named after Notion's palette (Figma "3.3 saved/archived"). */
export const savedGroupColors = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
] as const;
export type GroupColor = (typeof savedGroupColors)[number];

export type SavedGroup = {
  id: string;
  name: string;
  color: GroupColor;
  items: ItemRef[];
};

export const GROUP_NAME_MAX = 60;

export const itemKey = (ref: ItemRef) => `${ref.type}:${ref.id}`;

export const isGroupColor = (value: unknown): value is GroupColor =>
  savedGroupColors.includes(value as GroupColor);

/** The letter on a group's colored mark. */
export const groupInitial = (name: string) =>
  name.trim().charAt(0).toUpperCase() || "?";

/** The first color no group uses yet, then round-robin. */
export function nextGroupColor(
  groups: Pick<SavedGroup, "color">[],
): GroupColor {
  const used = new Set(groups.map(group => group.color));
  return (
    savedGroupColors.find(color => !used.has(color)) ??
    savedGroupColors[groups.length % savedGroupColors.length]
  );
}

/** Groups that contain every one of `items`. */
export function groupsContainingAll(
  groups: SavedGroup[],
  items: ItemRef[],
): Set<string> {
  const keys = items.map(itemKey);
  return new Set(
    groups
      .filter(group => {
        const inGroup = new Set(group.items.map(itemKey));
        return keys.length > 0 && keys.every(key => inGroup.has(key));
      })
      .map(group => group.id),
  );
}
