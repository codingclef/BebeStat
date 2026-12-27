"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CHILD_PHOTO_EDGE } from "@/lib/child-photo";
import type { Locale } from "@/lib/domain";

const strings = {
  ko: {
    title: "사진 맞추기", cancel: "취소", help: "사진을 움직이거나 두 손가락으로 확대하세요.",
    buttons: "버튼으로 조정", use: "이 사진 사용", busy: "저장 중",
    linked: "이 가족 구성원에게 보여요.", device: "이 기기에만 저장돼요.",
    bad: "이 사진을 열 수 없어요. JPG 또는 PNG 사진을 다시 선택해 주세요.",
    failed: "사진을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
    stage: "사진 위치: 화살표로 이동, 더하기 또는 빼기로 확대 및 축소",
    minus: "축소", plus: "확대", left: "왼쪽으로 이동", right: "오른쪽으로 이동", up: "위로 이동", down: "아래로 이동",
  },
  ja: {
    title: "写真を調整", cancel: "キャンセル", help: "写真を動かすか、2本の指で拡大してください。",
    buttons: "ボタンで調整", use: "この写真を使う", busy: "保存中",
    linked: "この家族のメンバーに表示されます。", device: "この端末にのみ保存されます。",
    bad: "写真を開けません。JPGまたはPNGを選んでください。",
    failed: "写真を保存できませんでした。時間をおいてもう一度お試しください。",
    stage: "写真の位置。矢印キーで移動、プラスまたはマイナスキーで拡大・縮小",
    minus: "縮小", plus: "拡大", left: "左へ移動", right: "右へ移動", up: "上へ移動", down: "下へ移動",
  },
} as const;

type Position = { x: number; y: number; zoom: number };
type ImageSize = { width: number; height: number };
const ORIGIN: Position = { x: 0, y: 0, zoom: 1 };
// Store offsets relative to a reference frame so resizing does not change the crop.
const FRAME = 260;
const ZOOM_STEP = 0.15;

function clampPosition(size: ImageSize, position: Position): Position {
  const zoom = Math.max(1, Math.min(4, position.zoom));
  const scale = FRAME * zoom / Math.min(size.width, size.height);
  const maxX = (size.width * scale - FRAME) / 2;
  const maxY = (size.height * scale - FRAME) / 2;
  return {
    x: Math.max(-maxX, Math.min(maxX, position.x)),
    y: Math.max(-maxY, Math.min(maxY, position.y)),
    zoom,
  };
}

function encodeCrop(image: HTMLImageElement, size: ImageSize, position: Position) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = CHILD_PHOTO_EDGE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("PHOTO_FAILED");

  const scale = CHILD_PHOTO_EDGE * position.zoom / Math.min(size.width, size.height);
  const width = size.width * scale;
  const height = size.height * scale;
  const ratio = CHILD_PHOTO_EDGE / FRAME;
  const radius = CHILD_PHOTO_EDGE / 2;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, CHILD_PHOTO_EDGE, CHILD_PHOTO_EDGE);
  context.beginPath();
  context.arc(radius, radius, radius, 0, Math.PI * 2);
  context.clip();
  context.drawImage(
    image, (CHILD_PHOTO_EDGE - width) / 2 + position.x * ratio,
    (CHILD_PHOTO_EDGE - height) / 2 + position.y * ratio, width, height,
  );
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("PHOTO_FAILED"));
    }, "image/jpeg", 0.86);
  });
}

export function ChildPhotoSheet({ file, name, locale, linked, onClose, onSave }: {
  file: File;
  name: string;
  locale: Locale;
  linked: boolean;
  onClose: () => void;
  onSave: (photo: Blob) => Promise<void>;
}) {
  const t = strings[locale];
  const [url, setUrl] = useState("");
  const [rejection, setRejection] = useState<"bad" | "failed" | null>(null);
  const [size, setSize] = useState<ImageSize | null>(null);
  const [position, setPosition] = useState(ORIGIN);
  const [saving, setSaving] = useState(false);
  const [side, setSide] = useState(1);
  const mounted = useRef(false);
  const latest = useRef<Position>(ORIGIN);
  const dialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, [number, number]>());

  useEffect(() => {
    mounted.current = true;
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    return () => {
      mounted.current = false;
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  const invalidFile = file.size === 0 || file.size > 12 * 1024 * 1024 || /svg/i.test(file.type) || /\.svgz?$/i.test(file.name);
  const visibleError = invalidFile ? "bad" : rejection;
  useEffect(() => {
    if (invalidFile) return;
    const source = URL.createObjectURL(file);
    const task = window.setTimeout(() => setUrl(source), 0);
    return () => {
      window.clearTimeout(task);
      URL.revokeObjectURL(source);
    };
  }, [file, invalidFile]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSide(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function update(next: Position) {
    if (!size || saving) return;
    latest.current = clampPosition(size, next);
    setPosition(latest.current);
  }

  function nudge(x: number, y: number) {
    const current = latest.current;
    update({ ...current, x: current.x + x, y: current.y + y });
  }

  function zoom(increment: number) {
    update({ ...latest.current, zoom: latest.current.zoom + increment });
  }

  function startPointer(event: PointerEvent<HTMLDivElement>) {
    if (!size || saving || pointers.current.size >= 2) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
  }

  function movePointer(event: PointerEvent<HTMLDivElement>) {
    const active = pointers.current;
    const previous = active.get(event.pointerId);
    if (!previous || !side) return;

    const { clientX: x, clientY: y } = event;
    active.set(event.pointerId, [x, y]);
    if (active.size === 1) {
      const scale = FRAME / side;
      nudge((x - previous[0]) * scale, (y - previous[1]) * scale);
      return;
    }
    const other = [...active].find(([id]) => id !== event.pointerId)?.[1];
    if (!other) return;
    const before = Math.hypot(previous[0] - other[0], previous[1] - other[1]);
    const after = Math.hypot(x - other[0], y - other[1]);
    if (before > 1) update({ ...latest.current, zoom: latest.current.zoom * after / before });
  }

  function endPointer(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
  }

  function adjustWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 12 : 4;
    switch (event.key) {
      case "ArrowLeft": nudge(-step, 0); break;
      case "ArrowRight": nudge(step, 0); break;
      case "ArrowUp": nudge(0, -step); break;
      case "ArrowDown": nudge(0, step); break;
      case "+":
      case "=": zoom(ZOOM_STEP); break;
      case "-": zoom(-ZOOM_STEP); break;
      default: return;
    }
    event.preventDefault();
  }

  async function save() {
    if (!size || !image.current || saving) return;
    setSaving(true);
    setRejection(null);
    try {
      const blob = await encodeCrop(image.current, size, latest.current);
      if (!mounted.current) return;
      await onSave(blob);
      if (mounted.current) onClose();
    } catch {
      if (mounted.current) setRejection("failed");
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  const shortSide = size ? Math.min(size.width, size.height) : FRAME;
  const width = (size?.width ?? FRAME) / shortSide * 100;
  const height = (size?.height ?? FRAME) / shortSide * 100;
  return (
    <dialog className="entry-sheet child-photo-sheet" ref={dialog} aria-labelledby="child-photo-title" onCancel={event => {
      event.preventDefault();
      if (!saving) onClose();
    }}>
      <span className="entry-sheet-handle" aria-hidden="true" />
      <button type="button" className="entry-close" onClick={onClose} disabled={saving}>{t.cancel}</button>
      <h2 id="child-photo-title">{name} · {t.title}</h2>
      <p>{t.help}</p>
      <div className="child-photo-adjust" ref={frame} tabIndex={0} role="group" aria-label={t.stage}
        onPointerDown={startPointer} onPointerMove={movePointer} onPointerUp={endPointer}
        onPointerCancel={endPointer} onLostPointerCapture={endPointer} onKeyDown={adjustWithKeyboard}>
        {url && (
          // eslint-disable-next-line @next/next/no-img-element -- transient browser object URL
          <img ref={image} src={url} alt="" draggable={false} onLoad={event => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (naturalWidth < 1 || naturalHeight < 1 || naturalWidth * naturalHeight > 24_000_000) {
              setRejection("bad");
              return;
            }
            setSize({ width: naturalWidth, height: naturalHeight });
          }} onError={() => setRejection("bad")} style={{
            width: `${width * position.zoom}%`,
            height: `${height * position.zoom}%`,
            translate: `calc(-50% + ${position.x * side / FRAME}px) calc(-50% + ${position.y * side / FRAME}px)`,
          }} />
        )}
        <span className="child-photo-adjust-mask" aria-hidden="true" />
      </div>
      <details className="child-photo-aid">
        <summary>{t.buttons}</summary>
        <div className="child-photo-buttons">
          <button type="button" aria-label={t.minus} onClick={() => zoom(-ZOOM_STEP)} disabled={saving}>−</button>
          <button type="button" aria-label={t.plus} onClick={() => zoom(ZOOM_STEP)} disabled={saving}>＋</button>
          <button type="button" aria-label={t.left} onClick={() => nudge(-8, 0)} disabled={saving}>←</button>
          <button type="button" aria-label={t.right} onClick={() => nudge(8, 0)} disabled={saving}>→</button>
          <button type="button" aria-label={t.up} onClick={() => nudge(0, -8)} disabled={saving}>↑</button>
          <button type="button" aria-label={t.down} onClick={() => nudge(0, 8)} disabled={saving}>↓</button>
        </div>
      </details>
      <p className="child-photo-disclosure">{linked ? t.linked : t.device}</p>
      {visibleError && <p className="child-photo-error" role="alert">{t[visibleError]}</p>}
      <button type="button" className="entry-submit" onClick={() => void save()} disabled={!size || saving}>
        {saving ? t.busy : t.use}
      </button>
    </dialog>
  );
}
