"use client";

import type { LibraryRow, LibraryView } from "@/lib/research-library/rows";
import type {
  GroupColor,
  ItemRef,
  SavedGroup,
} from "@/lib/research-library/saved";
import { useCallback, useEffect, useRef, useState } from "react";
import { itemKey } from "@/lib/research-library/saved";

export type ToastState = {
  id: number;
  message: string;
  tone: "success" | "error";
  undo?: () => void;
};

type RowsByView = Record<LibraryView, LibraryRow[]>;

const TOAST_MS = 6000;
const VIEW_OF = { pattern: "patterns", incident: "incidents" } as const;

export const rowRef = (row: LibraryRow): ItemRef => ({
  type: row.kind,
  id: row.id,
});

/**
 * Rows, saved groups and the toast for the research library.
 *
 * TODO(backend): Everything here is front-end only for now, so saving,
 * groups and archiving reset on reload. To persist them, call server actions
 * from these functions (each one already updates the page first, so they can
 * roll back if the server refuses).
 */
export function useLibraryState(
  initialRows: RowsByView,
  initialGroups: SavedGroup[],
) {
  const [rowsByView, setRowsByView] = useState(initialRows);
  const [groups, setGroups] = useState(initialGroups);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastId = useRef(0);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const showToast = useCallback((message: string, undo?: () => void) => {
    toastId.current += 1;
    setToast({ id: toastId.current, message, tone: "success", undo });
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);

  const patchRows = (
    refs: ItemRef[],
    change: (row: LibraryRow) => Partial<LibraryRow>,
  ) => {
    const keys = new Set(refs.map(itemKey));
    setRowsByView(current => {
      const next = { ...current };
      for (const view of new Set(refs.map(ref => VIEW_OF[ref.type]))) {
        next[view] = current[view].map(row =>
          keys.has(itemKey(rowRef(row))) ? { ...row, ...change(row) } : row,
        );
      }
      return next;
    });
  };

  const withoutItems = (group: SavedGroup, refs: ItemRef[]) => {
    const keys = new Set(refs.map(itemKey));
    return {
      ...group,
      items: group.items.filter(item => !keys.has(itemKey(item))),
    };
  };
  const withItems = (group: SavedGroup, refs: ItemRef[]) => {
    const keys = new Set(group.items.map(itemKey));
    return {
      ...group,
      items: [...group.items, ...refs.filter(ref => !keys.has(itemKey(ref)))],
    };
  };
  const countLabel = (refs: ItemRef[]) =>
    refs.length === 1 ? "1 item" : `${refs.length} items`;

  const markRead = (refs: ItemRef[]) =>
    patchRows(refs, () => ({ isNew: false }));

  /** Saves or unsaves items; unsaving also takes them out of every group. */
  const setSaved = (refs: ItemRef[], saved: boolean) => {
    patchRows(refs, () => ({ saved }));
    if (!saved) {
      setGroups(current => current.map(group => withoutItems(group, refs)));
    }
  };

  /** Adds items to and removes them from groups; adding also saves them. */
  const updateGroups = (refs: ItemRef[], add: string[], remove: string[]) => {
    if (add.length) patchRows(refs, () => ({ saved: true }));
    setGroups(current =>
      current.map(group =>
        add.includes(group.id)
          ? withItems(group, refs)
          : remove.includes(group.id)
            ? withoutItems(group, refs)
            : group,
      ),
    );
  };

  /** Creates a group with `refs` in it; the toast's Undo deletes it again. */
  const createGroup = (name: string, color: GroupColor, refs: ItemRef[]) => {
    const group: SavedGroup = {
      id: crypto.randomUUID(),
      name,
      color,
      items: refs,
    };
    setGroups(current => [...current, group]);
    if (refs.length) patchRows(refs, () => ({ saved: true }));
    showToast(refs.length ? `Saved to ${name}` : `Created ${name}`, () =>
      setGroups(current => current.filter(g => g.id !== group.id)),
    );
    return group;
  };

  const renameGroup = (groupId: string, name: string) =>
    setGroups(current =>
      current.map(g => (g.id === groupId ? { ...g, name } : g)),
    );

  const recolorGroup = (groupId: string, color: GroupColor) =>
    setGroups(current =>
      current.map(g => (g.id === groupId ? { ...g, color } : g)),
    );

  /** Deletes a group (its items stay saved); Undo puts it back. */
  const deleteGroup = (groupId: string) => {
    const index = groups.findIndex(g => g.id === groupId);
    if (index < 0) return;
    const group = groups[index];
    setGroups(current => current.filter(g => g.id !== groupId));
    showToast(`Deleted ${group.name}`, () =>
      setGroups(current => [
        ...current.slice(0, index),
        group,
        ...current.slice(index),
      ]),
    );
  };

  /** Archives items (for everyone, once there's a backend). */
  const archive = (refs: ItemRef[]) => {
    const archivedAt = new Date().toISOString();
    patchRows(refs, () => ({ archived: true, archivedAt, isNew: false }));
    showToast(`Archived ${countLabel(refs)}`, () => restore(refs, false));
  };

  const restore = (refs: ItemRef[], announce = true) => {
    patchRows(refs, () => ({ archived: false, archivedAt: null }));
    if (announce) showToast(`Restored ${countLabel(refs)}`);
  };

  /** Adds a newly created pattern or incident to the top of its list. */
  const addRow = (row: LibraryRow) => {
    const view = VIEW_OF[row.kind];
    setRowsByView(current => ({ ...current, [view]: [row, ...current[view]] }));
    showToast(`Created ${row.title}`, () =>
      setRowsByView(current => ({
        ...current,
        [view]: current[view].filter(existing => existing.id !== row.id),
      })),
    );
  };

  /** Removes items from the page. TODO(backend): delete them for everyone. */
  const deleteForever = (refs: ItemRef[]) => {
    const keys = new Set(refs.map(itemKey));
    const keep = (row: LibraryRow) => !keys.has(itemKey(rowRef(row)));
    setRowsByView(current => ({
      patterns: current.patterns.filter(keep),
      incidents: current.incidents.filter(keep),
    }));
    setGroups(current => current.map(group => withoutItems(group, refs)));
    showToast("Deleted forever");
  };

  return {
    rowsByView,
    groups,
    toast,
    dismissToast,
    actions: {
      addRow,
      markRead,
      setSaved,
      updateGroups,
      createGroup,
      renameGroup,
      recolorGroup,
      deleteGroup,
      archive,
      restore,
      deleteForever,
    },
  };
}

export type LibraryActions = ReturnType<typeof useLibraryState>["actions"];
