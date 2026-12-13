export const SOURCE_TIERS = ["1", "2", "3"] as const;

export type SourceTier = (typeof SOURCE_TIERS)[number];

export const CREDIBILITY_LABELS: Record<SourceTier, string> = {
  "1": "High",
  "2": "Medium",
  "3": "Low",
};

export function getCredibilityLabel(tier: string | null): string | null {
  return tier !== null && (SOURCE_TIERS as readonly string[]).includes(tier)
    ? CREDIBILITY_LABELS[tier as SourceTier]
    : null;
}

// ZAP's trusted-source list: tier 1 primary, tier 2 field intelligence,
// tier 3 discovery.
export const TIER_DESCRIPTIONS: Record<SourceTier, string> = {
  "1": "Primary sources: agencies, courts, research, platforms",
  "2": "Trusted field organizations, task forces and experts",
  "3": "Discovery only: news, newsletters, blogs, social media",
};

export const SOURCE_TYPES = ["Agency", "News", "Research", "Platform"] as const;

export type SourceType = (typeof SOURCE_TYPES)[number];

export type SourceFields = {
  name: string;
  tier: string;
  type: string;
  url: string;
};

export type SourceFormState = {
  // Set once the source is saved; the dialog closes on it.
  status?: "added" | "reactivated" | "updated";
  fields?: SourceFields;
  errors?: Partial<Record<keyof SourceFields, string>>;
  message?: string;
  inactiveMatch?: { sourceId: string; name: string };
};

type SourceParseResult =
  | { success: true; data: SourceFields; fields: SourceFields }
  | {
      success: false;
      fields: SourceFields;
      errors: NonNullable<SourceFormState["errors"]>;
    };

function normalizeUrl(input: string): string | undefined {
  const value = input.trim();

  try {
    const url = new URL(
      /^https?:\/\//i.test(value) ? value : `https://${value}`,
    );

    if (
      !/^([a-z\d-]+\.)+[a-z][a-z\d-]*$/.test(url.hostname) ||
      url.username ||
      url.password
    ) {
      return undefined;
    }

    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}${url.search}`;
  } catch {
    return undefined;
  }
}

export function parseSourceFormData(formData: FormData): SourceParseResult {
  const fields: SourceFields = {
    name: String(formData.get("name") ?? ""),
    tier: String(formData.get("tier") ?? ""),
    type: String(formData.get("type") ?? ""),
    url: String(formData.get("url") ?? ""),
  };
  const name = fields.name.trim();
  const url = normalizeUrl(fields.url);
  const errors: NonNullable<SourceFormState["errors"]> = {};

  if (!name) {
    errors.name = "Enter a name.";
  } else if (name.length > 255) {
    errors.name = "Name must be 255 characters or fewer.";
  }

  if (!(SOURCE_TIERS as readonly string[]).includes(fields.tier)) {
    errors.tier = "Choose a level.";
  }

  if (!(SOURCE_TYPES as readonly string[]).includes(fields.type)) {
    errors.type = "Choose a type.";
  }

  if (!url) {
    errors.url = "Enter a valid URL, like example.com.";
  }

  if (!url || Object.keys(errors).length > 0) {
    return { success: false, fields, errors };
  }

  return { success: true, data: { ...fields, name, url }, fields };
}
