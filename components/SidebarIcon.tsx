const icons = {
  search: (
    <>
      <circle cx="10.75" cy="10.75" r="6" />
      <path d="m15.25 15.25 4.25 4.25" />
    </>
  ),
  home: (
    <>
      <path d="m3 10 9-7 9 7v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
      <path d="M9 20v-7h6v7" />
    </>
  ),
  library: <path d="M5 4v16M10 7v13M14 5v15M17 6l4 13" />,
  people: (
    <>
      <circle cx="9" cy="7" r="3" />
      <path d="M15 4a3 3 0 0 1 0 6M2 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2m3-6a4 4 0 0 1 3 4v2" />
    </>
  ),
  sources: (
    <>
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18" />
    </>
  ),
  sidebar: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </>
  ),
  down: <path d="m7 10 5 5 5-5" />,
  account: <path d="m8 9 4-4 4 4m0 6-4 4-4-4" />,
};

export type SidebarIconName = keyof typeof icons;

export default function SidebarIcon({
  name,
  size = 19,
}: {
  name: SidebarIconName;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[name]}
    </svg>
  );
}
