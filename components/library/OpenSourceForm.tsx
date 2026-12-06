import type { ReactNode } from "react";

export default function OpenSourceForm({
  itemId,
  children,
}: {
  itemId: string;
  children: ReactNode;
}) {
  return (
    <form action="/accidents/open" method="POST" rel="noopener" target="_blank">
      <input name="itemId" type="hidden" value={itemId} />
      {children}
    </form>
  );
}
