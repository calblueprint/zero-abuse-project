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
}: {
  name: SidebarIconName;
  active?: boolean;
}) {
  const assetName =
    name === "home" && !active
      ? "home-inactive"
      : name === "library" && active
        ? "library-active"
        : name;
  return <AtlasIcon name={assetName} />;
}
