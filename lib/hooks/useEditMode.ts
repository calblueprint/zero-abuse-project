"use client";

import type { ChangeEvent } from "react";
import { useEffect, useState, useTransition } from "react";
import { draftChanges, leaveMessage } from "@/lib/edit";
import useLeaveGuard from "./useLeaveGuard";

type SaveResult = { ok: true } | { ok: false; message: string };

/**
 * Universal edit mode (Figma 4.3): one Edit button turns every editable field
 * into an input, saves send only what changed, and leaving with unsaved
 * changes asks first, in the save bar.
 */
export default function useEditMode<T extends Record<string, string>>({
  initial,
  labels,
  fallbackHref,
  onSave,
}: {
  initial: T;
  // How each field is named in "Your new title will be lost…".
  labels: Record<keyof T, string>;
  fallbackHref: string;
  onSave: (changes: Partial<T>) => Promise<SaveResult>;
}) {
  const guard = useLeaveGuard({
    fallbackHref,
    warnOnUnload: true,
    interceptLinks: true,
  });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const changes = editing ? draftChanges(initial, draft) : {};
  const changed = Object.keys(changes) as (keyof T)[];
  const dirty = changed.length > 0;

  const { setDirty } = guard;
  useEffect(() => {
    setDirty(dirty);
  }, [dirty, setDirty]);

  const start = () => {
    setDraft(initial);
    setError(null);
    setEditing(true);
  };

  const stop = () => {
    setDirty(false);
    setError(null);
    setEditing(false);
  };

  // The Edit button again: with changes, ask first, like leaving does.
  const toggle = () => {
    if (!editing) start();
    else guard.guard(stop);
  };

  const save = (afterSave?: () => void) =>
    startSaving(async () => {
      setError(null);
      const result = await onSave(changes);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setDirty(false);
      setEditing(false);
      afterSave?.();
    });

  const field = (key: keyof T) => ({
    value: draft[key],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setDraft(current => ({ ...current, [key]: event.target.value })),
  });

  const set = (key: keyof T, value: string) =>
    setDraft(current => ({ ...current, [key]: value }));

  // The save bar's answer: Discard leaves, Keep editing stays.
  const answerLeave = (proceed: boolean) => {
    if (proceed) setEditing(false);
    guard.leave(proceed);
  };

  return {
    editing,
    draft,
    dirty,
    saving,
    error,
    leaving: guard.leaving,
    leaveMessage: leaveMessage(changed.map(key => labels[key])),
    toggle,
    cancel: stop,
    save: () => save(),
    saveAndLeave: () => save(() => guard.leave(true)),
    answerLeave,
    field,
    set,
  };
}
