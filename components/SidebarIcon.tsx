import AtlasIcon from "./AtlasIcon";

export type SidebarIconName =
  | "search"
  | "home"
  | "library"
  | "people"
  | "sources"
  | "sidebar"
  | "down"
  | "account";

export default function SidebarIcon({
  name,
  active = false,
  size,
}: {
  name: SidebarIconName;
  active?: boolean;
  size?: number;
}) {
  const assetName =
    name === "home" && !active
      ? "home-inactive"
      : name === "library" && active
        ? "library-active"
        : name;
  return <AtlasIcon name={assetName} size={size} />;
}
