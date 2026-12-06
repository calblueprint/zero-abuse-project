"use client";

import type {
  DateFilter,
  DateRange,
  FilterCategory,
  LibraryFilters,
} from "@/lib/research-library/filters";
import type { LocationTreeNode } from "@/lib/research-library/locations";
import type {
  DateField,
  LibraryRow,
  LibraryView,
  TopicGroup,
} from "@/lib/research-library/rows";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import Image from "next/image";
import styled, { css } from "styled-components";
import CheckboxCheckedIcon from "@/assets/icons/research-library/filters/checkbox-checked.svg";
import ChevronDownIcon from "@/assets/icons/research-library/filters/chevron-down.svg";
import ChevronRightIcon from "@/assets/icons/research-library/filters/chevron-right.svg";
import RadioSelectedIcon from "@/assets/icons/research-library/filters/radio-selected.svg";
import RadioIcon from "@/assets/icons/research-library/filters/radio.svg";
import {
  evidenceOptions,
  priorityOptions,
} from "@/lib/library/pattern-filters";
import INTELLIGENCE_TAXONOMY from "@/lib/library/taxonomy";
import {
  capitalize,
  DATE_FIELD_LABELS,
  DATE_FIELDS,
  DATE_RANGE_LABELS,
  splitTopicKey,
  toggleValue,
  TOPIC_GROUP_LABELS,
  TOPIC_GROUPS,
  topicKey,
} from "@/lib/research-library/filters";
import { US_KEY } from "@/lib/research-library/locations";
import COLORS from "@/styles/colors";

/** Counts rows that pass every other category's filters and `predicate`. */
export type CountFor = (
  category: FilterCategory,
  predicate: (row: LibraryRow) => boolean,
) => number;

type OptionsProps = {
  view: LibraryView;
  rows: LibraryRow[];
  filters: LibraryFilters;
  onChange: (filters: LibraryFilters) => void;
  countFor: CountFor;
};

// Topic

const TAXONOMY_BY_GROUP: Record<TopicGroup, readonly string[]> = {
  exploitation: INTELLIGENCE_TAXONOMY.exploitationTypes,
  platforms: INTELLIGENCE_TAXONOMY.platforms,
  populations: INTELLIGENCE_TAXONOMY.affectedPopulations,
};
const RECENT_LIMIT = 3;
const recentStorageKey = (view: LibraryView) =>
  `research-library:recent-topics:${view}`;

// TODO: Store recent topics per user; for now they live in this browser.
function readRecent(view: LibraryView): string[] {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(recentStorageKey(view)) ?? "[]",
    );
    return Array.isArray(stored)
      ? stored.filter((key): key is string => typeof key === "string")
      : [];
  } catch {
    return [];
  }
}

function writeRecent(view: LibraryView, keys: string[]) {
  try {
    window.localStorage.setItem(recentStorageKey(view), JSON.stringify(keys));
  } catch {
    // Storage can be unavailable (private mode); recents are a convenience.
  }
}

export function TopicOptions({
  view,
  rows,
  filters,
  onChange,
  countFor,
}: OptionsProps) {
  const groups = TOPIC_GROUPS[view];
  const [query, setQuery] = useState("");
  // Options only render while the panel is open, so this runs in the browser.
  const [recent, setRecent] = useState(() => readRecent(view));
  const [expanded, setExpanded] = useState<ReadonlySet<TopicGroup>>(() => {
    const withSelection = groups.filter(group =>
      filters.topics.some(key => key.startsWith(`${group}:`)),
    );
    const firstWithTopics = groups.find(
      group =>
        view === "incidents" ||
        rows.some(row => row.facets.topics[group].length > 0),
    );
    return new Set(
      withSelection.length
        ? withSelection
        : firstWithTopics
          ? [firstWithTopics]
          : [],
    );
  });

  // Patterns' topics come from their data; incidents also list the taxonomy so
  // empty topics show as greyed out.
  const valuesByGroup = useMemo(() => {
    const result = {} as Record<TopicGroup, string[]>;
    for (const group of groups) {
      const values = new Set(rows.flatMap(row => row.facets.topics[group]));
      if (view === "incidents") {
        TAXONOMY_BY_GROUP[group].forEach(value => values.add(value));
      }
      result[group] = [...values].sort((a, b) => a.localeCompare(b));
    }
    return result;
  }, [groups, rows, view]);

  const countValue = (group: TopicGroup, value: string) =>
    countFor("topic", row => row.facets.topics[group].includes(value));
  const toggle = (group: TopicGroup, value: string) => {
    const key = topicKey(group, value);
    const topics = toggleValue(filters.topics, key);
    if (topics.includes(key)) {
      const nextRecent = [key, ...recent.filter(item => item !== key)].slice(
        0,
        RECENT_LIMIT,
      );
      setRecent(nextRecent);
      writeRecent(view, nextRecent);
    }
    onChange({ ...filters, topics });
  };
  const option = (group: TopicGroup, value: string, nested = false) => {
    const key = topicKey(group, value);
    return (
      <CheckOption
        key={`${nested ? "n" : "f"}-${key}`}
        label={capitalize(value)}
        count={countValue(group, value)}
        checked={filters.topics.includes(key)}
        onToggle={() => toggle(group, value)}
        nested={nested}
      />
    );
  };

  const search = query.trim().toLowerCase();
  if (search) {
    const matches = groups.flatMap(group =>
      valuesByGroup[group]
        .filter(value => value.toLowerCase().includes(search))
        .map(value => [group, value] as const),
    );
    return (
      <>
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="Search topics"
        />
        {matches.length ? (
          matches.map(([group, value]) => option(group, value))
        ) : (
          <EmptyText>No topics match “{query.trim()}”.</EmptyText>
        )}
      </>
    );
  }

  const recentOptions = recent
    .map(splitTopicKey)
    .filter(
      ([group, value]) =>
        groups.includes(group) && valuesByGroup[group]?.includes(value),
    );

  return (
    <>
      <SearchBox
        value={query}
        onChange={setQuery}
        placeholder="Search topics"
      />
      {recentOptions.length > 0 && (
        <>
          <SectionLabel>Recent</SectionLabel>
          {recentOptions.map(([group, value]) => option(group, value))}
          <Divider />
        </>
      )}
      <SectionLabel>All topics</SectionLabel>
      {/* Groups with nothing in them (e.g. patterns without a topic) are hidden. */}
      {groups
        .filter(group => valuesByGroup[group].length > 0)
        .map(group => {
          const open = expanded.has(group);
          return (
            <div key={group}>
              <GroupRow
                type="button"
                aria-expanded={open}
                onClick={() => {
                  const next = new Set(expanded);
                  if (open) next.delete(group);
                  else next.add(group);
                  setExpanded(next);
                }}
              >
                <GroupLabel>{TOPIC_GROUP_LABELS[group]}</GroupLabel>
                <OptionCount>
                  {countFor(
                    "topic",
                    row => row.facets.topics[group].length > 0,
                  )}
                </OptionCount>
                <Image
                  src={open ? ChevronDownIcon : ChevronRightIcon}
                  alt=""
                  width={14}
                  height={14}
                />
              </GroupRow>
              {open &&
                valuesByGroup[group].map(value => option(group, value, true))}
            </div>
          );
        })}
    </>
  );
}

// Date

const RANGES = Object.keys(DATE_RANGE_LABELS) as Exclude<DateRange, "custom">[];

export function DateOptions({ view, filters, onChange }: OptionsProps) {
  const fields = DATE_FIELDS[view];
  const [field, setField] = useState<DateField>(
    filters.date?.field ?? (view === "incidents" ? "incident" : "emerged"),
  );
  const [showCustom, setShowCustom] = useState(
    filters.date?.range === "custom",
  );
  const setDate = (date: DateFilter | null) => onChange({ ...filters, date });

  if (showCustom) {
    const current: DateFilter =
      filters.date?.range === "custom"
        ? filters.date
        : { field, range: "custom" };
    const setBound = (bound: "from" | "to", value: string) => {
      const next: DateFilter = { ...current, field, range: "custom" };
      if (value) next[bound] = value;
      else delete next[bound];
      setDate(next.from || next.to ? next : null);
    };
    return (
      <>
        <BackButton type="button" onClick={() => setShowCustom(false)}>
          ‹ Date ranges
        </BackButton>
        <DateInputs>
          <DateLabel>
            From
            <DateInput
              type="date"
              value={current.from ?? ""}
              max={current.to}
              onChange={event => setBound("from", event.target.value)}
            />
          </DateLabel>
          <DateLabel>
            To
            <DateInput
              type="date"
              value={current.to ?? ""}
              min={current.from}
              onChange={event => setBound("to", event.target.value)}
            />
          </DateLabel>
        </DateInputs>
      </>
    );
  }

  const selectedRange = filters.date?.range ?? null;
  return (
    <>
      {fields.length > 1 && (
        <Segmented role="radiogroup" aria-label="Date type">
          {fields.map(option => (
            <Segment
              key={option}
              type="button"
              role="radio"
              aria-checked={field === option}
              $active={field === option}
              onClick={() => {
                setField(option);
                if (filters.date) setDate({ ...filters.date, field: option });
              }}
            >
              {DATE_FIELD_LABELS[option]}
            </Segment>
          ))}
        </Segmented>
      )}
      <Spacer />
      <div role="radiogroup" aria-label="Date range">
        {RANGES.map(range => (
          <RadioOption
            key={range}
            label={DATE_RANGE_LABELS[range]}
            checked={selectedRange === range}
            onSelect={() => setDate({ field, range })}
          />
        ))}
        <RadioOption
          label="Any time"
          checked={selectedRange === null}
          onSelect={() => setDate(null)}
        />
      </div>
      <Divider />
      <NavRow type="button" onClick={() => setShowCustom(true)}>
        <span>Custom range…</span>
        <Image src={ChevronRightIcon} alt="" width={14} height={14} />
      </NavRow>
    </>
  );
}

// Location

export function LocationOptions({
  filters,
  onChange,
  countFor,
  tree,
}: OptionsProps & { tree: Map<string, LocationTreeNode> }) {
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const current = currentKey ? tree.get(currentKey) : undefined;

  const count = (key: string) =>
    countFor("location", row =>
      row.facets.locations.some(path => path.some(node => node.key === key)),
    );
  const toggle = (key: string) =>
    onChange({ ...filters, locations: toggleValue(filters.locations, key) });
  const nodeOption = (
    node: LocationTreeNode,
    nested: boolean,
    context?: string,
  ) => (
    <CheckOption
      key={node.key}
      label={node.label}
      context={context}
      count={count(node.key)}
      checked={filters.locations.includes(node.key)}
      onToggle={() => toggle(node.key)}
      nested={nested}
      onOpen={
        node.children.length && !context
          ? () => setCurrentKey(node.key)
          : undefined
      }
    />
  );

  const otherCountries = [...tree.values()]
    .filter(node => node.level === "country" && node.key !== US_KEY)
    .sort((a, b) => a.label.localeCompare(b.label));
  const us = tree.get(US_KEY);

  const searchBox = (
    <SearchBox
      value={query}
      onChange={setQuery}
      placeholder="Search a country, state, county or city"
    />
  );

  if (!tree.size) {
    return (
      <>
        {searchBox}
        <EmptyText>No incidents have a location yet.</EmptyText>
      </>
    );
  }

  const search = query.trim().toLowerCase();
  if (search) {
    const matches = [...tree.values()]
      .filter(node => node.label.toLowerCase().includes(search))
      .sort((a, b) => a.label.localeCompare(b.label));
    return (
      <>
        {searchBox}
        {matches.length ? (
          matches.map(node =>
            nodeOption(
              node,
              false,
              node.parentKey ? tree.get(node.parentKey)?.label : undefined,
            ),
          )
        ) : (
          <EmptyText>No places match “{query.trim()}”.</EmptyText>
        )}
      </>
    );
  }

  const trail: LocationTreeNode[] = [];
  for (let node = current; node;) {
    trail.unshift(node);
    node = node.parentKey ? tree.get(node.parentKey) : undefined;
  }

  return (
    <>
      {searchBox}
      {current ? (
        <>
          <Path aria-label="Location path">
            <PathLink type="button" onClick={() => setCurrentKey(null)}>
              All places
            </PathLink>
            {trail.map((node, index) => (
              <PathItem key={node.key}>
                <PathSeparator>/</PathSeparator>
                {index === trail.length - 1 ? (
                  <PathCurrent>{node.label}</PathCurrent>
                ) : (
                  <PathLink
                    type="button"
                    onClick={() => setCurrentKey(node.key)}
                  >
                    {node.label}
                  </PathLink>
                )}
              </PathItem>
            ))}
          </Path>
          <CheckOption
            label={`All of ${current.label}`}
            count={count(current.key)}
            checked={filters.locations.includes(current.key)}
            onToggle={() => toggle(current.key)}
            bold
          />
          {current.children.map(key => {
            const child = tree.get(key);
            return child ? nodeOption(child, true) : null;
          })}
          {current.key.startsWith(US_KEY) && otherCountries.length > 0 && (
            <>
              <Divider />
              <SectionLabel>Other countries</SectionLabel>
              {otherCountries.map(node => nodeOption(node, false))}
            </>
          )}
        </>
      ) : (
        <>
          {us && nodeOption(us, false)}
          {otherCountries.length > 0 && (
            <>
              {us && <Divider />}
              <SectionLabel>
                {us ? "Other countries" : "Countries"}
              </SectionLabel>
              {otherCountries.map(node => nodeOption(node, false))}
            </>
          )}
        </>
      )}
    </>
  );
}

// Simple lists: priority, evidence, platform, source

export function ListOptions({
  filters,
  onChange,
  countFor,
  rows,
  category,
}: OptionsProps & {
  category: "priority" | "evidence" | "platform" | "source";
}) {
  const [query, setQuery] = useState("");
  const options = useMemo((): { value: string; label: string }[] => {
    switch (category) {
      case "priority":
        return priorityOptions.map(value => ({ value, label: value }));
      case "evidence":
        return evidenceOptions.map(value => ({ value, label: value }));
      case "platform":
        return [...new Set(rows.flatMap(row => row.facets.platforms))]
          .sort((a, b) => a.localeCompare(b))
          .map(value => ({ value, label: capitalize(value) }));
      case "source": {
        const names = new Map<string, string>();
        for (const row of rows) {
          if (row.facets.source) {
            names.set(row.facets.source.id, row.facets.source.name);
          }
        }
        return [...names]
          .map(([value, label]) => ({ value, label }))
          .sort((a, b) => a.label.localeCompare(b.label));
      }
    }
  }, [category, rows]);

  const key = {
    priority: "priorities",
    evidence: "evidence",
    platform: "platforms",
    source: "sources",
  } as const;
  const selected = filters[key[category]];
  const matches = (row: LibraryRow, value: string) =>
    category === "priority"
      ? row.facets.priority === value
      : category === "evidence"
        ? row.facets.evidence === value
        : category === "platform"
          ? row.facets.platforms.includes(value)
          : row.facets.source?.id === value;
  const search = query.trim().toLowerCase();
  const visible = search
    ? options.filter(option => option.label.toLowerCase().includes(search))
    : options;

  return (
    <>
      {options.length > 8 && (
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder={`Search ${category === "source" ? "sources" : "platforms"}`}
        />
      )}
      {visible.length ? (
        visible.map(option => (
          <CheckOption
            key={option.value}
            label={option.label}
            count={countFor(category, row => matches(row, option.value))}
            checked={selected.includes(option.value)}
            onToggle={() =>
              onChange({
                ...filters,
                [key[category]]: toggleValue(selected, option.value),
              })
            }
          />
        ))
      ) : (
        <EmptyText>Nothing to filter by yet.</EmptyText>
      )}
    </>
  );
}

// Building blocks

function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <Search
      type="search"
      value={value}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={event => onChange(event.target.value)}
    />
  );
}

function CheckOption({
  label,
  context,
  count,
  checked,
  onToggle,
  nested = false,
  bold = false,
  onOpen,
}: {
  label: string;
  /** Muted text after the label, e.g. the parent place in search results. */
  context?: string;
  count: number;
  checked: boolean;
  onToggle: () => void;
  nested?: boolean;
  bold?: boolean;
  /** Shows a chevron that drills into the option. */
  onOpen?: () => void;
}) {
  const empty = count === 0 && !checked;
  return (
    <OptionRow $nested={nested}>
      <OptionLabel $empty={empty} $bold={bold}>
        <Checkbox
          type="checkbox"
          checked={checked}
          disabled={empty}
          onChange={onToggle}
        />
        <OptionText>
          {label}
          {context && <OptionContext> · {context}</OptionContext>}
        </OptionText>
        <OptionCount $empty={empty}>{count}</OptionCount>
      </OptionLabel>
      {onOpen && (
        <OpenButton type="button" aria-label={`Open ${label}`} onClick={onOpen}>
          <Image src={ChevronRightIcon} alt="" width={14} height={14} />
        </OpenButton>
      )}
    </OptionRow>
  );
}

function RadioOption({
  label,
  checked,
  onSelect,
}: {
  label: string;
  checked: boolean;
  onSelect: () => void;
}): ReactNode {
  return (
    <OptionRow>
      <OptionLabel>
        <Radio type="radio" checked={checked} onChange={onSelect} />
        <OptionText>{label}</OptionText>
      </OptionLabel>
    </OptionRow>
  );
}

// Styles (Figma "3.2 library filters" panel options)

const rowPadding = css<{ $nested?: boolean }>`
  padding: 8px 10px 8px ${({ $nested }) => ($nested ? "18px" : "10px")};
`;

export const SectionLabel = styled.p`
  margin: 0;
  padding: 10px 10px 4px;
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  font-weight: 500;
  line-height: normal;
`;

export const Divider = styled.hr`
  width: calc(100% - 20px);
  height: 1px;
  margin: 6px 10px;
  border: none;
  background: ${COLORS.rdPanelDivider};
`;

const Search = styled.input`
  width: 100%;
  padding: 9px 14px;
  border: none;
  border-radius: 999px;
  outline: none;
  background: ${COLORS.rdTintNeutral};
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 13.5px;
  line-height: normal;

  &::placeholder {
    color: ${COLORS.rdTextSubtle};
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px ${COLORS.rdAccentTint};
  }
`;

const OptionRow = styled.div<{ $nested?: boolean }>`
  display: flex;
  align-items: center;
  border-radius: 10px;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }

  > label {
    ${rowPadding}
  }
`;

const OptionLabel = styled.label<{ $empty?: boolean; $bold?: boolean }>`
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
  color: ${({ $empty }) => ($empty ? COLORS.rdTextFaint : COLORS.rdTextInk)};
  font-size: 13.5px;
  font-weight: ${({ $bold }) => ($bold ? 500 : 400)};
  line-height: normal;
  cursor: ${({ $empty }) => ($empty ? "default" : "pointer")};
`;

const OptionText = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const OptionContext = styled.span`
  color: ${COLORS.rdTextSubtle};
`;

const OptionCount = styled.span<{ $empty?: boolean }>`
  flex: none;
  color: ${({ $empty }) => ($empty ? COLORS.rdTextDisabled : COLORS.rdTextFaint)};
  font-size: 12.5px;
  font-weight: 400;
`;

const inputBase = css`
  flex: none;
  width: 16px;
  height: 16px;
  margin: 0;
  appearance: none;
  cursor: inherit;

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const Checkbox = styled.input`
  ${inputBase}
  border: 1.25px solid ${COLORS.rdBorderStrong};
  border-radius: 5px;
  background: ${COLORS.surface};

  &:checked {
    border: none;
    background: url(${CheckboxCheckedIcon.src}) center / 16px 16px no-repeat;
  }
`;

const Radio = styled.input`
  ${inputBase}
  background: url(${RadioIcon.src}) center / 16px 16px no-repeat;

  &:checked {
    background-image: url(${RadioSelectedIcon.src});
  }
`;

const OpenButton = styled.button`
  display: flex;
  flex: none;
  align-self: stretch;
  align-items: center;
  padding: 0 10px 0 4px;
  border: none;
  background: none;
  cursor: pointer;
`;

const GroupRow = styled.button`
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: 10px;
  background: none;
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 13.5px;
  line-height: normal;
  text-align: left;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }
`;

const GroupLabel = styled.span`
  flex: 1;
  font-weight: 500;
`;

const NavRow = styled(GroupRow)`
  > span {
    flex: 1;
  }
`;

const EmptyText = styled.p<{ $nested?: boolean }>`
  margin: 0;
  padding: 8px 10px 8px ${({ $nested }) => ($nested ? "18px" : "10px")};
  color: ${COLORS.rdTextSubtle};
  font-size: 13px;
`;

const Segmented = styled.div`
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: ${COLORS.rdTintNeutral};
`;

const Segment = styled.button<{ $active: boolean }>`
  flex: 1;
  padding: 6px 0;
  border: 1px solid
    ${({ $active }) => ($active ? COLORS.rdBorder : "transparent")};
  border-radius: 999px;
  background: ${({ $active }) => ($active ? COLORS.surface : "transparent")};
  color: ${({ $active }) => ($active ? COLORS.rdTextInk : COLORS.rdTextSubtle)};
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: normal;
  cursor: pointer;
`;

const Spacer = styled.div`
  height: 6px;
`;

const BackButton = styled.button`
  align-self: flex-start;
  padding: 6px 10px;
  border: none;
  background: none;
  color: ${COLORS.rdAccent};
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
`;

const DateInputs = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 4px 10px 8px;
`;

const DateLabel = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  font-weight: 500;
`;

const DateInput = styled.input`
  padding: 8px 12px;
  border: 1px solid ${COLORS.rdBorder};
  border-radius: 10px;
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 13.5px;
`;

const Path = styled.nav`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 10px 10px 4px;
  font-size: 12.5px;
  line-height: normal;
`;

const PathItem = styled.span`
  display: contents;
`;

const PathLink = styled.button`
  padding: 0;
  border: none;
  background: none;
  color: ${COLORS.rdAccent};
  font: inherit;
  font-weight: 500;
  cursor: pointer;
`;

const PathSeparator = styled.span`
  color: ${COLORS.rdTextDisabled};
`;

const PathCurrent = styled.span`
  color: ${COLORS.rdTextSubtle};
  font-weight: 500;
`;
