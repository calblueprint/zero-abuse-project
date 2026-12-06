/** A location row as stored in item_locations (see scripts/intelligence). */
export type ItemLocation = {
  itemId: string;
  countryCode: string | null;
  stateCode: string | null;
  countyName: string | null;
  city: string | null;
  regions: string[];
  /** Country name as written in the source, for places outside the US. */
  rawCountry: string | null;
};

export type LocationLevel = "country" | "region" | "state" | "county" | "city";

/** One step of a location, from the country down. */
export type LocationNode = { key: string; label: string; level: LocationLevel };

// The four US Census Bureau regions; `regions` may also hold coast labels.
const CENSUS_REGIONS = ["Northeast", "Midwest", "South", "West"];

const US_STATES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "District of Columbia",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
  PR: "Puerto Rico",
};

const US_NAMES = new Set([
  "us",
  "usa",
  "u.s.",
  "u.s.a.",
  "united states",
  "united states of america",
]);

export const US_KEY = "US";

/**
 * The path of a location from the country down, e.g. United States › South ›
 * Texas › Harris County. Keys contain their ancestors, so selecting a node
 * matches everything below it.
 */
export function locationPath(location: ItemLocation): LocationNode[] {
  const rawCountry = location.rawCountry?.trim() ?? "";
  const isUs =
    location.countryCode === "US" ||
    Boolean(location.stateCode) ||
    US_NAMES.has(rawCountry.toLowerCase());

  if (!isUs) {
    return rawCountry
      ? [{ key: `country|${rawCountry}`, label: rawCountry, level: "country" }]
      : [];
  }

  const path: LocationNode[] = [
    { key: US_KEY, label: "United States", level: "country" },
  ];
  const region = location.regions.find(value => CENSUS_REGIONS.includes(value));
  if (region) {
    path.push({ key: `US|${region}`, label: region, level: "region" });
  }
  const state = location.stateCode?.toUpperCase();
  if (!state) return path;
  path.push({
    key: `US|${state}`,
    label: US_STATES[state] ?? state,
    level: "state",
  });
  const county = location.countyName?.trim();
  if (county) {
    path.push({ key: `US|${state}|${county}`, label: county, level: "county" });
  }
  const city = location.city?.trim();
  if (city) {
    path.push({
      key: `US|${state}|${county ?? ""}|${city}`,
      label: city,
      level: "city",
    });
  }
  return path;
}

export type LocationTreeNode = LocationNode & {
  parentKey: string | null;
  children: string[];
};

/** Every location node in the rows, keyed by node key, with child links. */
export function buildLocationTree(
  paths: LocationNode[][],
): Map<string, LocationTreeNode> {
  const tree = new Map<string, LocationTreeNode>();
  for (const path of paths) {
    path.forEach((node, index) => {
      const parentKey = index > 0 ? path[index - 1].key : null;
      if (!tree.has(node.key)) {
        tree.set(node.key, { ...node, parentKey, children: [] });
      }
      if (parentKey) {
        const parent = tree.get(parentKey);
        if (parent && !parent.children.includes(node.key)) {
          parent.children.push(node.key);
        }
      }
    });
  }
  for (const node of tree.values()) {
    node.children.sort((a, b) =>
      (tree.get(a)?.label ?? a).localeCompare(tree.get(b)?.label ?? b),
    );
  }
  return tree;
}
