import Image from "next/image";
import account from "@/assets/icons/atlas/account.svg";
import alert from "@/assets/icons/atlas/alert.svg";
import chevron from "@/assets/icons/atlas/chevron.svg";
import clock from "@/assets/icons/atlas/clock.svg";
import down from "@/assets/icons/atlas/down.svg";
import globe from "@/assets/icons/atlas/globe.svg";
import homeInactive from "@/assets/icons/atlas/home-inactive.svg";
import home from "@/assets/icons/atlas/home.svg";
import incident from "@/assets/icons/atlas/incident.svg";
import libraryActive from "@/assets/icons/atlas/library-active.svg";
import library from "@/assets/icons/atlas/library.svg";
import patternRecent from "@/assets/icons/atlas/pattern-recent.svg";
import patternSummary from "@/assets/icons/atlas/pattern-summary.svg";
import pattern from "@/assets/icons/atlas/pattern.svg";
import people from "@/assets/icons/atlas/people.svg";
import searchLarge from "@/assets/icons/atlas/search-large.svg";
import search from "@/assets/icons/atlas/search.svg";
import sidebar from "@/assets/icons/atlas/sidebar.svg";
import sources from "@/assets/icons/atlas/sources.svg";

const icons = {
  "home-inactive": homeInactive,
  "library-active": libraryActive,
  "pattern-summary": patternSummary,
  sidebar,
  search,
  home,
  library,
  people,
  sources,
  down,
  account,
  clock,
  "search-large": searchLarge,
  pattern,
  "pattern-recent": patternRecent,
  chevron,
  incident,
  alert,
  globe,
};

export type AtlasIconName = keyof typeof icons;

export default function AtlasIcon({ name }: { name: AtlasIconName }) {
  const asset = icons[name];
  // Sources includes a white fill; masking it would hide the globe's grid.
  if (name === "sources") {
    return (
      <Image
        src={asset}
        alt=""
        aria-hidden="true"
        data-atlas-icon={name}
        width={asset.width}
        height={asset.height}
        style={{ flexShrink: 0 }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-atlas-icon={name}
      style={{
        display: "inline-block",
        flexShrink: 0,
        width: asset.width,
        height: asset.height,
        backgroundColor:
          name === "down" || name === "chevron" ? "#a1a1aa" : "currentColor",
        maskImage: `url("${asset.src}")`,
        maskRepeat: "no-repeat",
        maskPosition: "center",
      }}
    />
  );
}
