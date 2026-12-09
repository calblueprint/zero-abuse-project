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
  size,
}: {
  name: SidebarIconName;
  size?: number;
}) {
  return <AtlasIcon name={name} size={size} />;
}
