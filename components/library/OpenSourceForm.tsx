import type { ReactNode } from "react";

export default function OpenSourceForm({
  itemId,
  documentId,
  children,
}: {
  itemId: string;
  // One of the incident's sources; its lead source when left out.
  documentId?: string;
  children: ReactNode;
}) {
  return (
    <form action="/accidents/open" method="POST" rel="noopener" target="_blank">
      <input name="itemId" type="hidden" value={itemId} />
      {documentId && (
        <input name="documentId" type="hidden" value={documentId} />
      )}
      {children}
    </form>
  );
}
