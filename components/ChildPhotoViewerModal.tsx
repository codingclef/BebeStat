"use client";

import { useEffect, useRef } from "react";
import { CHILD_PHOTO_EDGE } from "@/lib/child-photo";
import type { Locale } from "@/lib/domain";

const strings = {
  ko: { close: "닫기" },
  ja: { close: "閉じる" },
} as const;

export function ChildPhotoViewerModal({
  url,
  name,
  ageLabel,
  locale,
  onClose,
}: {
  url: string;
  name: string;
  ageLabel: string;
  locale: Locale;
  onClose: () => void;
}) {
  const t = strings[locale];
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    card.current?.focus({ preventScroll: true });
    return () => {
      if (element?.open) element.close();
    };
  }, []);

  return (
    <dialog
      className="entry-sheet child-photo-viewer"
      ref={dialog}
      aria-labelledby="child-photo-viewer-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="child-photo-viewer-card" ref={card} tabIndex={-1}>
        <button type="button" className="entry-close" onClick={onClose}>
          {t.close}
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated, transient Blob not an optimizer route */}
        <img
          className="child-photo-viewer-img"
          src={url}
          width={CHILD_PHOTO_EDGE}
          height={CHILD_PHOTO_EDGE}
          alt=""
        />
        <h2 id="child-photo-viewer-title" className="child-photo-viewer-name">
          {name}
        </h2>
        <p className="child-photo-viewer-age">{ageLabel}</p>
      </div>
    </dialog>
  );
}
