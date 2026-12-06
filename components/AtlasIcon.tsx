import type { CSSProperties } from "react";
import account from "@/assets/icons/account-selector.svg";
import alert from "@/assets/icons/alert-circle.svg";
import check from "@/assets/icons/check.svg";
import chevron from "@/assets/icons/chevron-down.svg";
import clock from "@/assets/icons/clock.svg";
import close from "@/assets/icons/close.svg";
import globe from "@/assets/icons/globe.svg";
import home from "@/assets/icons/home.svg";
import incident from "@/assets/icons/incident.svg";
import library from "@/assets/icons/library.svg";
import pattern from "@/assets/icons/metric-new-patterns.svg";
import more from "@/assets/icons/more.svg";
import people from "@/assets/icons/people.svg";
import search from "@/assets/icons/search.svg";
import sidebar from "@/assets/icons/sidebar-toggle.svg";
import sliders from "@/assets/icons/sliders.svg";
import statusDot from "@/assets/icons/status-dot.svg";

const icons = {
  account,
  alert,
  check,
  chevron,
  down: chevron,
  clock,
  close,
  globe,
  sources: globe,
  home,
  "home-inactive": home,
  library,
  "library-active": library,
  incident,
  pattern,
  "pattern-summary": pattern,
  "pattern-recent": pattern,
  more,
  people,
  search,
  "search-large": search,
  sidebar,
  sliders,
  "status-dot": statusDot,
};

export type AtlasIconName = keyof typeof icons;
type IconDirection = "down" | "right" | "up" | "left";
const rotations: Record<IconDirection, number> = {
  down: 0,
  right: -90,
  up: 180,
  left: 90,
};
const sizes: Partial<Record<AtlasIconName, number>> = {
  search: 16,
  "search-large": 20,
  chevron: 16,
  "pattern-recent": 15,
};

/** Shared decorative icons. Give the surrounding control an accessible label. */
export default function AtlasIcon({
  name,
  size,
  color,
  direction,
  className,
  style,
}: {
  name: AtlasIconName;
  size?: number;
  color?: string;
  direction?: IconDirection;
  className?: string;
  style?: CSSProperties;
}) {
  const asset = icons[name];
  const dimension = size ?? sizes[name] ?? asset.width;
  const chevronIcon = name === "down" || name === "chevron";
  const rotation =
    rotations[direction ?? (name === "chevron" ? "right" : "down")];
  return (
    <span
      aria-hidden="true"
      data-atlas-icon={name}
      className={className}
      style={{
        display: "inline-block",
        flexShrink: 0,
        width: dimension,
        height: dimension,
        backgroundColor: color ?? (chevronIcon ? "#a1a1aa" : "currentColor"),
        maskImage: `url("${asset.src}")`,
        maskRepeat: "no-repeat",
        maskPosition: "center",
        maskSize: "100% 100%",
        transform:
          chevronIcon && rotation ? `rotate(${rotation}deg)` : undefined,
        ...style,
      }}
    />
  );
}
