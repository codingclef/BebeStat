"use client";

import { useEffect } from "react";

type SavedStyle = {
  overflow: string;
  position: string;
  top: string;
  left: string;
  right: string;
  width: string;
};

function keepFocusedControlVisible(target: HTMLElement) {
  const sheet = target.closest<HTMLElement>(".entry-sheet");
  if (!sheet) return;

  const viewport = window.visualViewport;
  const viewportTop = viewport?.offsetTop ?? 0;
  const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
  const sheetRect = sheet.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const safeTop = Math.max(sheetRect.top, viewportTop) + 16;
  const safeBottom = Math.min(sheetRect.bottom, viewportBottom) - 24;

  if (targetRect.bottom > safeBottom) {
    sheet.scrollBy({ top: targetRect.bottom - safeBottom, behavior: "smooth" });
  } else if (targetRect.top < safeTop) {
    sheet.scrollBy({ top: targetRect.top - safeTop, behavior: "smooth" });
  }
}

/**
 * Keeps an open record sheet inside the visual viewport while preventing
 * scroll chaining into the page behind it on iOS Safari and Android Chrome.
 */
export function useEntrySheetBehavior(open: boolean) {
  useEffect(() => {
    if (!open) return;

    const root = document.documentElement;
    const body = document.body;
    const backgroundScreen = document.querySelector<HTMLElement>(".app-frame > .screen");
    const windowScrollY = window.scrollY;
    const backgroundScrollTop = backgroundScreen?.scrollTop ?? 0;
    const rootOverflow = root.style.overflow;
    const bodyStyle: SavedStyle = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
    };
    const screenOverflow = backgroundScreen?.style.overflow ?? "";
    const screenOverscroll = backgroundScreen?.style.overscrollBehavior ?? "";
    const pendingFocusChecks = new Set<number>();

    root.dataset.entrySheetOpen = "true";
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${windowScrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    if (backgroundScreen) {
      backgroundScreen.style.overflow = "hidden";
      backgroundScreen.style.overscrollBehavior = "none";
    }

    const updateVisualViewport = () => {
      const viewport = window.visualViewport;
      root.style.setProperty("--entry-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
      root.style.setProperty("--entry-viewport-offset-top", `${viewport?.offsetTop ?? 0}px`);
    };

    const queueVisibilityCheck = (target: HTMLElement, delay: number) => {
      const timeout = window.setTimeout(() => {
        pendingFocusChecks.delete(timeout);
        keepFocusedControlVisible(target);
      }, delay);
      pendingFocusChecks.add(timeout);
    };

    const handleFocus = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement) || !event.target.closest(".entry-sheet")) return;
      queueVisibilityCheck(event.target, 80);
      queueVisibilityCheck(event.target, 320);
    };

    updateVisualViewport();
    window.visualViewport?.addEventListener("resize", updateVisualViewport);
    window.visualViewport?.addEventListener("scroll", updateVisualViewport);
    document.addEventListener("focusin", handleFocus);

    return () => {
      pendingFocusChecks.forEach((timeout) => window.clearTimeout(timeout));
      window.visualViewport?.removeEventListener("resize", updateVisualViewport);
      window.visualViewport?.removeEventListener("scroll", updateVisualViewport);
      document.removeEventListener("focusin", handleFocus);
      delete root.dataset.entrySheetOpen;
      root.style.overflow = rootOverflow;
      root.style.removeProperty("--entry-viewport-height");
      root.style.removeProperty("--entry-viewport-offset-top");
      body.style.overflow = bodyStyle.overflow;
      body.style.position = bodyStyle.position;
      body.style.top = bodyStyle.top;
      body.style.left = bodyStyle.left;
      body.style.right = bodyStyle.right;
      body.style.width = bodyStyle.width;
      if (backgroundScreen) {
        backgroundScreen.style.overflow = screenOverflow;
        backgroundScreen.style.overscrollBehavior = screenOverscroll;
      }
      window.scrollTo({ top: windowScrollY, behavior: "instant" });
      backgroundScreen?.scrollTo({ top: backgroundScrollTop, behavior: "instant" });
    };
  }, [open]);
}
