const MEMBER_CAPABILITIES = [
  "Browse and search the intelligence library",
  "View emerging patterns",
] as const;

const ADMIN_CAPABILITIES = [
  "Browse and edit the intelligence library",
  "Create intelligence items and emerging patterns",
  "Review and confirm emerging patterns",
  "Manage intelligence sources",
  "Approve and reject access requests",
  "Manage people and access",
] as const;

const ADMIN_CAPABILITY_SUMMARY = [
  ADMIN_CAPABILITIES[0],
  "Create and review intelligence items and patterns",
  "Manage people, access requests and sources",
] as const;

export const getCapabilities = (
  isAdmin: boolean,
  format: "full" | "summary" = "full",
): readonly string[] =>
  isAdmin
    ? format === "summary"
      ? ADMIN_CAPABILITY_SUMMARY
      : ADMIN_CAPABILITIES
    : MEMBER_CAPABILITIES;
