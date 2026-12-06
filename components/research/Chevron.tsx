import Image from "next/image";
import ChevronIcon from "@/assets/icons/chevron-down.svg";

const TURNS = { down: 0, left: 90, up: 180, right: 270 } as const;

// The one chevron icon, turned to point where it's needed.
export default function Chevron({
  direction,
}: {
  direction: keyof typeof TURNS;
}) {
  return (
    <Image
      src={ChevronIcon}
      alt=""
      width={14}
      height={14}
      style={{ transform: `rotate(${TURNS[direction]}deg)` }}
    />
  );
}
