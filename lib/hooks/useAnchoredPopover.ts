"use client";

import type { ToggleEvent } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

type AnchoredPopoverOptions = {
  // Line the popover up with the anchor's left ("start") or right ("end") edge.
  align?: "start" | "end";
  // Gap between the anchor and the popover, in px.
  offset?: number;
  // Make the popover as wide as the anchor (form selects).
  matchWidth?: boolean;
};

// How far the trigger may move, in px, before scrolling closes the popover.
const SCROLL_CLOSE_DISTANCE = 200;

/**
 * Wires a trigger to a native `popover="auto"` element. The browser handles
 * outside clicks, Escape and the top layer (so table scroll areas and modal
 * dialogs don't clip it); this hook places it next to the trigger and keeps
 * it there through small scrolls. A long scroll, or one that takes the
 * trigger off screen, closes it.
 *
 * Remember `type="button"` on the trigger: a submit button ignores
 * popovertarget. Style the popover's display under `:popover-open` only.
 */
export default function useAnchoredPopover<
  Anchor extends HTMLElement = HTMLButtonElement,
  Popover extends HTMLElement = HTMLDivElement,
>({
  align = "start",
  offset = 6,
  matchWidth = false,
}: AnchoredPopoverOptions = {}) {
  const id = useId();
  const anchorRef = useRef<Anchor>(null);
  const popoverRef = useRef<Popover>(null);
  const [isOpen, setIsOpen] = useState(false);
  // Where the trigger was when the popover opened, and the side it opened on.
  const opened = useRef({ left: 0, top: 0, above: false });

  const close = useCallback(() => {
    popoverRef.current?.hidePopover();
  }, []);

  const onBeforeToggle = (event: ToggleEvent<Popover>) => {
    const anchor = anchorRef.current;
    const popover = popoverRef.current;

    if (event.newState !== "open" || !anchor || !popover) return;

    const rect = anchor.getBoundingClientRect();
    popover.style.top = `${rect.bottom + offset}px`;

    if (align === "end") {
      popover.style.left = "auto";
      popover.style.right = `${document.documentElement.clientWidth - rect.right}px`;
    } else {
      popover.style.right = "auto";
      popover.style.left = `${rect.left}px`;
    }

    if (matchWidth) {
      popover.style.width = `${rect.width}px`;
    }
  };

  // Places the open popover against the trigger, on the side it opened on.
  const reposition = useCallback(() => {
    const anchor = anchorRef.current;
    const popover = popoverRef.current;

    if (!anchor || !popover) return;

    const rect = anchor.getBoundingClientRect();
    const height = popover.offsetHeight;
    const width = popover.offsetWidth;
    const viewportWidth = document.documentElement.clientWidth;
    const left = align === "end" ? rect.right - width : rect.left;

    // Keep wide panels on screen when their trigger is near either edge.
    popover.style.right = "auto";
    popover.style.left = `${Math.max(0, Math.min(left, viewportWidth - width))}px`;
    popover.style.top = `${
      opened.current.above ? rect.top - offset - height : rect.bottom + offset
    }px`;
  }, [align, offset]);

  const onToggle = (event: ToggleEvent<Popover>) => {
    const open = event.newState === "open";
    const anchor = anchorRef.current;
    const popover = popoverRef.current;

    setIsOpen(open);

    if (!open || !anchor || !popover) return;

    // Flip above the trigger when it doesn't fit below.
    const rect = anchor.getBoundingClientRect();
    const height = popover.offsetHeight;

    opened.current = {
      left: rect.left,
      top: rect.top,
      above:
        rect.bottom + offset + height > window.innerHeight &&
        rect.top - offset - height >= 0,
    };
    reposition();
  };

  // The position is fixed to the viewport, so the popover follows its trigger
  // while the page scrolls a little and closes once it has scrolled far.
  useEffect(() => {
    if (!isOpen) return;

    const handleScroll = (event: Event) => {
      const anchor = anchorRef.current;

      // Scrolling inside the popover itself never moves the trigger.
      if (!anchor || popoverRef.current?.contains(event.target as Node)) {
        return;
      }

      const rect = anchor.getBoundingClientRect();
      const moved = Math.hypot(
        rect.left - opened.current.left,
        rect.top - opened.current.top,
      );

      if (
        moved > SCROLL_CLOSE_DISTANCE ||
        rect.bottom < 0 ||
        rect.top > window.innerHeight
      ) {
        close();
      } else {
        reposition();
      }
    };

    window.addEventListener("scroll", handleScroll, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", close);

    return () => {
      window.removeEventListener("scroll", handleScroll, { capture: true });
      window.removeEventListener("resize", close);
    };
  }, [isOpen, close, reposition]);

  return {
    id,
    isOpen,
    close,
    reposition,
    anchorRef,
    popoverRef,
    anchorProps: { ref: anchorRef, popoverTarget: id },
    popoverProps: {
      ref: popoverRef,
      id,
      popover: "auto" as const,
      onBeforeToggle,
      onToggle,
    },
  };
}
