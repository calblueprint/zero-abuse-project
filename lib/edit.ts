// Only the fields someone actually changed, trimmed, so saves never resend
// values they didn't touch.
export function draftChanges<T extends Record<string, string>>(
  initial: T,
  draft: T,
): Partial<T> {
  const changes: Partial<T> = {};
  for (const key of Object.keys(initial) as (keyof T)[]) {
    const value = draft[key].trim();
    if (value !== initial[key].trim()) changes[key] = value as T[keyof T];
  }
  return changes;
}

const listOf = (items: string[]) =>
  items.length > 1
    ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
    : (items[0] ?? "");

// "Your new title will be lost if you leave now."
export function leaveMessage(fields: string[]): string {
  if (!fields.length) return "Your changes will be lost if you leave now.";
  if (fields.length === 1) {
    return `Your new ${fields[0]} will be lost if you leave now.`;
  }
  return `Your changes to the ${listOf(fields)} will be lost if you leave now.`;
}
