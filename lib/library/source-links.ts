const MAX_URL_LENGTH = 2048;

// A pasted link as we store it: http(s) only, no credentials, no #fragment.
export function normalizeSourceUrl(input: string): string | null {
  const value = input.trim();
  if (!value || value.length > MAX_URL_LENGTH) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password || !url.hostname.includes(".")) return null;

  url.hash = "";
  return url.toString();
}

// A pasted link's title: "nytimes.com/2026/10/sextortion".
export function linkTitle(url: string): string {
  const { hostname, pathname } = new URL(url);
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Keep the encoded path.
  }
  path = path.replace(/\/+$/, "");
  return `${hostname.replace(/^www\./i, "")}${path}`.slice(0, 300);
}
