"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import type { Locale, MilkType } from "@/lib/domain";
import { bottleDurationFromParts, MAX_BOTTLE_FEEDING_DURATION_SECONDS } from "@/lib/bottle-duration";
import { DEFAULT_BOTTLE_PRESETS } from "@/lib/feeding-hints";
import { BottleIcon, CheckIcon } from "./Icons";
import { appCopy } from "./record-display";

export type BottleDraft = { milkType: MilkType; amount: string; unknown: boolean; minutes: string; seconds: string };

const bottleDraftCopy = {
  ko: {
    confirm: "입력을 그만둘까요?", confirmDetail: "아직 저장하지 않았어요. 닫으면 입력한 젖병 수유 내용이 사라져요.",
    discard: "입력 버리기", resume: "계속 입력", pending: "기록 중…",
    profileChanged: "선택한 아이가 바뀌었어요. 다른 탭에서 원래 아이로 돌아오면 저장할 수 있어요.",
    failed: "저장하지 못했어요. 입력한 내용을 확인하고 다시 시도해 주세요.",
  },
  ja: {
    confirm: "入力をやめますか？", confirmDetail: "まだ保存していません。閉じると、入力した哺乳びん授乳の内容が消えます。",
    discard: "入力を破棄", resume: "入力を続ける", pending: "記録中…",
    profileChanged: "選択中の赤ちゃんが変わりました。別のタブで元の赤ちゃんに戻すと保存できます。",
    failed: "保存できませんでした。入力内容を確認し、もう一度お試しください。",
  },
} as const;

export function BottleEntrySheet({
  locale,
  profileChanged,
  quickAmounts = DEFAULT_BOTTLE_PRESETS,
  isDynamicAmounts = false,
  onClose,
  onSave,
}: {
  locale: Locale;
  profileChanged: boolean;
  quickAmounts?: readonly number[];
  isDynamicAmounts?: boolean;
  onClose: () => void;
  onSave: (input: BottleDraft) => Promise<void>;
}) {
  const t = appCopy[locale];
  const c = bottleDraftCopy[locale];
  const amountInputId = useId();
  const [milkType, setMilkType] = useState<MilkType | null>(null);
  const [amount, setAmount] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [minutes, setMinutes] = useState("");
  const [seconds, setSeconds] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sheet = useRef<HTMLElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const draftAlert = useRef<HTMLParagraphElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const restore = useRef<{ control: HTMLElement | null; scroll: number }>(null);
  const lastControl = useRef<HTMLElement | null>(null);
  const inFlight = useRef(false);
  const dirty = milkType !== null || amount !== "" || unknown || minutes !== "" || seconds !== "";
  const canSave = !profileChanged && milkType !== null && bottleDurationFromParts(minutes, seconds).valid
    && (unknown || (amount !== "" && Number.isFinite(Number(amount)) && Number(amount) >= 0));

  useEffect(() => {
    if (confirm) {
      keepEditing.current?.focus();
      return;
    }
    if (restore.current && sheet.current) {
      const { control, scroll } = restore.current;
      restore.current = null;
      (control?.isConnected ? control : firstChoice.current)?.focus({ preventScroll: true });
      sheet.current.scrollTop = scroll;
    }
  }, [confirm]);

  function discard() {
    if (inFlight.current) return;
    onClose();
  }

  function requestClose() {
    if (inFlight.current) return;
    if (confirm) { setConfirm(false); return; }
    if (!dirty) { discard(); return; }
    restore.current = { control: lastControl.current, scroll: sheet.current?.scrollTop ?? 0 };
    setConfirm(true);
  }

  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.repeat || event.isComposing) return;
    event.preventDefault();
    requestClose();
  });

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => onEscape(event);
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  useEffect(() => {
    if (failed && !busy) (saveButton.current?.disabled ? draftAlert.current : saveButton.current)?.focus();
  }, [failed, busy]);

  async function submit() {
    if (inFlight.current || confirm || !canSave || milkType === null) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await onSave({ milkType, amount, unknown, minutes, seconds });
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const numericAmount = amount === "" ? Number.NaN : Number(amount);
  const canStepDown = !unknown && Number.isFinite(numericAmount) && numericAmount > 0;
  const canStepUp = !unknown && (!Number.isFinite(numericAmount) || numericAmount < 9_990);

  function stepAmount(delta: number) {
    const base = Number.isFinite(numericAmount) && numericAmount >= 0 ? Math.round(numericAmount) : 0;
    const next = Math.max(0, Math.min(9_990, base + delta));
    setAmount(String(next));
    setUnknown(false);
  }

  return <div className="entry-backdrop">
    <button className="bottle-entry-dismiss-layer" type="button" tabIndex={-1} aria-hidden="true"
      onMouseDown={(event) => event.preventDefault()} onClick={requestClose} />
    <section ref={sheet} className={confirm ? "entry-sheet bottle-create-sheet bottle-discard-sheet" : "entry-sheet bottle-create-sheet"} role="dialog" aria-modal="true"
      aria-labelledby={confirm ? "bottle-discard-title" : "entry-sheet-title"} aria-describedby={confirm ? "bottle-discard-detail" : undefined}
      aria-busy={busy || undefined} tabIndex={-1}>
      <div hidden={confirm}>
        <span className="entry-sheet-handle" aria-hidden="true" />
        <button className="entry-close" type="button" disabled={busy} onClick={requestClose}>{t.close}</button>
        <div className="entry-heading"><span className="entry-icon"><BottleIcon /></span><div><h2 id="entry-sheet-title">{t.bottleTitle}</h2><p>{t.bottleHelp}</p></div></div>
        <fieldset className="bottle-entry-controls" disabled={busy} onFocus={(event) => { if (event.target instanceof HTMLElement) lastControl.current = event.target; }}>
          <fieldset className="milk-type-choice"><legend>{t.milkType}</legend><div>
            <button type="button" ref={firstChoice} autoFocus className={milkType === "FORMULA" ? "active" : ""} aria-pressed={milkType === "FORMULA"} onClick={() => setMilkType("FORMULA")}>{t.formula}</button>
            <button type="button" className={milkType === "EXPRESSED_BREAST_MILK" ? "active" : ""} aria-pressed={milkType === "EXPRESSED_BREAST_MILK"} onClick={() => setMilkType("EXPRESSED_BREAST_MILK")}>{t.expressedMilk}</button>
          </div></fieldset>
          <fieldset className="amount-choice"><legend>{t.quickAmount}{isDynamicAmounts && <span className="bottle-dynamic-hint">{locale === "ko" ? " · 최근 섭취량" : "・最近の量"}</span>}</legend><div className="amount-chips">
            {quickAmounts.map((ml) => <button type="button" key={ml} className={!unknown && amount === String(ml) ? "active" : ""} aria-pressed={!unknown && amount === String(ml)} onClick={() => { setAmount(String(ml)); setUnknown(false); }}>{ml}<span>ml</span></button>)}
          </div></fieldset>
          <div className="amount-field"><label htmlFor={amountInputId}>{t.amountLabel}</label><div className="amount-stepper-row">
            <button type="button" className="amount-step-btn" aria-label={locale === "ko" ? "10ml 줄이기" : "10ml減らす"} disabled={!canStepDown} onClick={() => stepAmount(-10)}>-10</button>
            <span className="amount-input-wrap">
              <input id={amountInputId} type="number" inputMode="decimal" min="0" step="1" aria-label={t.amountLabel} value={unknown ? "" : amount} disabled={unknown} placeholder="0" onChange={(event) => { setAmount(event.target.value); setUnknown(false); }} /><b>ml</b>
            </span>
            <button type="button" className="amount-step-btn" aria-label={locale === "ko" ? "10ml 늘리기" : "10ml増やす"} disabled={!canStepUp} onClick={() => stepAmount(10)}>+10</button>
          </div></div>
          <button className={unknown ? "unknown-amount active" : "unknown-amount"} type="button" aria-pressed={unknown} onClick={() => { setUnknown(!unknown); setAmount(""); }}><span>{unknown && <CheckIcon />}</span>{t.amountUnknown}</button>
          <BottleDurationFields compact locale={locale} minutes={minutes} setMinutes={setMinutes} seconds={seconds} setSeconds={setSeconds} />
        </fieldset>
        {(profileChanged || failed) && <p ref={draftAlert} className="bottle-draft-alert" role="alert" tabIndex={-1}>{profileChanged ? c.profileChanged : c.failed}</p>}
        <button ref={saveButton} className="entry-submit" type="button" disabled={!canSave || busy} onClick={() => void submit()}>{busy ? c.pending : t.saveBottle}</button>
      </div>
      {confirm && <div className="bottle-discard-content">
        <h2 id="bottle-discard-title">{c.confirm}</h2><p id="bottle-discard-detail">{c.confirmDetail}</p>
        <div className="bottle-discard-actions">
          <button type="button" onClick={discard}>{c.discard}</button>
          <button type="button" ref={keepEditing} onClick={() => setConfirm(false)}>{c.resume}</button>
        </div>
      </div>}
    </section>
  </div>;
}

export function BottleDurationFields({ locale, minutes, setMinutes, seconds, setSeconds, compact = false }: { locale: Locale; minutes: string; setMinutes: (value: string) => void; seconds: string; setSeconds: (value: string) => void; compact?: boolean }) {
  const t = appCopy[locale];
  const parsed = bottleDurationFromParts(minutes, seconds);
  const hasValue = minutes !== "" || seconds !== "";
  return <fieldset className="bottle-duration-fields">
    <legend>{t.bottleDuration}</legend>
    <div>
      <label>{!compact && <span>{t.minutes}</span>}<span className="duration-input-wrap"><input aria-label={locale === "ko" ? "젖병 수유 시간 분" : "哺乳びん授乳時間 分"} type="number" inputMode="numeric" min="0" max={MAX_BOTTLE_FEEDING_DURATION_SECONDS / 60} step="1" placeholder="0" value={minutes} onChange={(event) => setMinutes(event.target.value)} /><b>{t.minutes}</b></span></label>
      <label>{!compact && <span>{t.seconds}</span>}<span className="duration-input-wrap"><input aria-label={locale === "ko" ? "젖병 수유 시간 초" : "哺乳びん授乳時間 秒"} type="number" inputMode="numeric" min="0" max="59" step="1" placeholder="0" value={seconds} onChange={(event) => setSeconds(event.target.value)} /><b>{t.seconds}</b></span></label>
    </div>
    {hasValue && !parsed.valid && <small role="alert">{locale === "ko" ? "1초 이상 6시간 이내로 입력해주세요. 초는 0~59까지예요." : "1秒以上6時間以内で入力してください。秒は0〜59です。"}</small>}
  </fieldset>;
}
