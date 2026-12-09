"use client";

import type { MouseEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type HistoryEntry = { index: number; url: string | null };
type BrowserNavigation = EventTarget & { currentEntry: HistoryEntry | null };

/**
 * Asks before unsaved edits are lost. Wrap anything that would leave them in
 * `guard`; with edits it waits until `leave(true)` (Discard) or
 * `leave(false)` (Keep editing). The caller shows the question.
 */
export default function useLeaveGuard({
  fallbackHref,
  warnOnUnload = false,
  interceptLinks = false,
}: {
  // Where a guarded link with no href goes.
  fallbackHref: string;
  // Also ask the browser before a reload or closing the tab.
  warnOnUnload?: boolean;
  // Guard every in-app link on the page, the sidebar's included.
  interceptLinks?: boolean;
}) {
  const router = useRouter();
  const dirty = useRef(false);
  const [hasEdits, setHasEdits] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);

  const setDirty = useCallback((value: boolean) => {
    dirty.current = value;
    setHasEdits(value);
  }, []);

  const guard = (next: () => void) => {
    if (dirty.current) setPendingLeave(() => next);
    else next();
  };

  const leave = (proceed: boolean) => {
    const next = pendingLeave;
    setPendingLeave(null);
    if (proceed && next) {
      dirty.current = false;
      next();
    }
  };

  const navigate = (target: string) => guard(() => router.push(target));

  // Plain links still work without JavaScript; with unsaved edits, ask first.
  const guardLink = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!dirty.current || event.metaKey || event.ctrlKey || event.shiftKey) {
      return;
    }
    event.preventDefault();
    navigate(event.currentTarget.getAttribute("href") ?? fallbackHref);
  };

  // Runs before Next's Link handler, which skips prevented clicks.
  useEffect(() => {
    if (!interceptLinks || !hasEdits) return;

    const handleClick = (event: globalThis.MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.target === "_blank" ||
        anchor.hasAttribute("download")
      ) {
        return;
      }
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      ) {
        return;
      }

      event.preventDefault();
      if (dirty.current) {
        setPendingLeave(() => () => router.push(url.pathname + url.search));
      } else {
        router.push(url.pathname + url.search);
      }
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [interceptLinks, hasEdits, router]);

  useEffect(() => {
    if (!interceptLinks) return;
    const navigation = (window as Window & { navigation?: BrowserNavigation })
      .navigation;
    if (!navigation) return;

    let current = navigation.currentEntry;
    let restore: { index: number; destination: number } | null = null;

    const trackEntry = (event: Event) => {
      if (
        (event as Event & { navigationType?: string }).navigationType !==
        "traverse"
      ) {
        current = navigation.currentEntry;
      }
    };

    const guardTraversal = (event: PopStateEvent) => {
      const destination = navigation.currentEntry;
      if (!destination || destination.index < 0) return;

      if (restore?.index === destination.index) {
        event.stopImmediatePropagation();
        const target = restore.destination;
        restore = null;
        if (dirty.current) {
          setPendingLeave(
            () => () => window.history.go(target - destination.index),
          );
        }
        return;
      }

      const previous = current;
      if (
        !dirty.current ||
        !previous?.url ||
        !destination.url ||
        previous.index < 0 ||
        previous.index === destination.index ||
        new URL(previous.url).pathname === new URL(destination.url).pathname
      ) {
        current = destination;
        return;
      }

      // Restore the editor's history entry before Next handles the traversal.
      // Replay the original traversal only if the user confirms leaving.
      event.stopImmediatePropagation();
      restore = { index: previous.index, destination: destination.index };
      window.history.go(previous.index - destination.index);
    };

    navigation.addEventListener("currententrychange", trackEntry);
    window.addEventListener("popstate", guardTraversal, true);
    return () => {
      navigation.removeEventListener("currententrychange", trackEntry);
      window.removeEventListener("popstate", guardTraversal, true);
    };
  }, [interceptLinks]);

  useEffect(() => {
    if (!warnOnUnload || !hasEdits) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers only ask when this is set.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [warnOnUnload, hasEdits]);

  return {
    hasEdits,
    setDirty,
    guard,
    leave,
    navigate,
    guardLink,
    leaving: pendingLeave !== null,
  };
}
