import type { ReactNode } from "react";

export default function OpenSourceForm({
  itemId,
  sourceId,
  children,
}: {
  itemId: string;
  // A source attached to the incident; left out, its own source opens.
  sourceId?: string;
  children: ReactNode;
}) {
  return (
    <form action="/accidents/open" method="POST" rel="noopener" target="_blank">
      <input name="itemId" type="hidden" value={itemId} />
      {sourceId && <input name="sourceId" type="hidden" value={sourceId} />}
      {children}
    </form>
  );
}
