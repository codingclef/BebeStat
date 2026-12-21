"use client";

import { useEffect, useRef } from "react";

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
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) return;
    const rememberOpener = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      openerRef.current = event.target.closest<HTMLElement>("button, a[href], [role='button']");
    };
    const rememberKeyboardOpener = (event: MouseEvent) => {
      if (event.detail === 0) rememberOpener(event);
    };
    document.addEventListener("pointerdown", rememberOpener, true);
    document.addEventListener("click", rememberKeyboardOpener, true);
    return () => {
      document.removeEventListener("pointerdown", rememberOpener, true);
      document.removeEventListener("click", rememberKeyboardOpener, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const root = document.documentElement;
    const body = document.body;
    const sheet = document.querySelector<HTMLElement>(".entry-sheet");
    const backgroundScreen = document.querySelector<HTMLElement>(".app-frame > .screen");
    const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previouslyFocused = openerRef.current?.isConnected ? openerRef.current : activeElement;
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
    const screenAriaHidden = backgroundScreen?.getAttribute("aria-hidden") ?? null;
    const screenWasInert = backgroundScreen?.inert ?? false;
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
      backgroundScreen.inert = true;
      backgroundScreen.setAttribute("aria-hidden", "true");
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

    const focusableSelector = [
      "button:not(:disabled)",
      "input:not(:disabled)",
      "select:not(:disabled)",
      "textarea:not(:disabled)",
      "a[href]",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");
    const handleTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !sheet) return;
      const focusable = Array.from(sheet.querySelectorAll<HTMLElement>(focusableSelector)).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) {
        event.preventDefault();
        sheet.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable.at(-1)!;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const needsWrap = !active || !sheet.contains(active) || active.tabIndex === -1;
      if (event.shiftKey && (active === first || needsWrap)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || needsWrap)) {
        event.preventDefault();
        first.focus();
      }
    };

    const focusFrame = window.requestAnimationFrame(() => {
      if (!sheet || sheet.contains(document.activeElement)) return;
      (sheet.querySelector<HTMLElement>("[autofocus]") ?? sheet.querySelector<HTMLElement>(focusableSelector) ?? sheet).focus();
    });

    updateVisualViewport();
    window.visualViewport?.addEventListener("resize", updateVisualViewport);
    window.visualViewport?.addEventListener("scroll", updateVisualViewport);
    document.addEventListener("focusin", handleFocus);
    document.addEventListener("keydown", handleTab);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      pendingFocusChecks.forEach((timeout) => window.clearTimeout(timeout));
      window.visualViewport?.removeEventListener("resize", updateVisualViewport);
      window.visualViewport?.removeEventListener("scroll", updateVisualViewport);
      document.removeEventListener("focusin", handleFocus);
      document.removeEventListener("keydown", handleTab);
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
        backgroundScreen.inert = screenWasInert;
        if (screenAriaHidden === null) backgroundScreen.removeAttribute("aria-hidden");
        else backgroundScreen.setAttribute("aria-hidden", screenAriaHidden);
      }
      window.scrollTo({ top: windowScrollY, behavior: "instant" });
      backgroundScreen?.scrollTo({ top: backgroundScrollTop, behavior: "instant" });
      if (previouslyFocused?.isConnected) {
        // WebKit may apply the closing button's default focus after this
        // effect cleanup. Restore on the next frame so the opener wins.
        window.requestAnimationFrame(() => {
          if (previouslyFocused.isConnected) previouslyFocused.focus();
        });
      }
    };
  }, [open]);
}
