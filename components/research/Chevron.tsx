import AtlasIcon from "@/components/AtlasIcon";
import COLORS from "@/styles/colors";

type Direction = NonNullable<
  React.ComponentProps<typeof AtlasIcon>["direction"]
>;

export default function Chevron({ direction }: { direction: Direction }) {
  return (
    <AtlasIcon
      name="down"
      direction={direction}
      size={14}
      color={COLORS.secondaryText}
    />
  );
}
