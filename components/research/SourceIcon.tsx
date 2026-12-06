import styled from "styled-components";

const COLORS = [
  "#1E5AA8",
  "#0B2A4A",
  "#F2711C",
  "#C0392B",
  "#2E7D5B",
  "#6B4FBB",
];

// The same site always gets the same color.
function colorFor(domain: string): string {
  let hash = 0;
  for (const char of domain) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

// Letter circle for a source; real favicons come later.
export default function SourceIcon({
  domain,
  name,
}: {
  domain: string;
  name?: string | null;
}) {
  const letter = Array.from((name || domain).trim())[0]?.toUpperCase() ?? "?";
  return (
    <Circle $color={colorFor(domain)} aria-hidden="true">
      {letter}
    </Circle>
  );
}

const Circle = styled.span<{ $color: string }>`
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border: 1.5px solid #fff;
  border-radius: 999px;
  background: ${({ $color }) => $color};
  color: #fff;
  font-size: 8.8px;
  font-weight: 600;
  line-height: normal;
`;
