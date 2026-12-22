"use client";

import { useState } from "react";
import type { Baby, CareEvent, DiaperAmount, Locale, MilkType, StoolColor, StoolConsistency, UpdateEventInput } from "@/lib/domain";
import { bottleDurationFromParts, bottleDurationParts } from "@/lib/bottle-duration";
import { fromDateTimeLocal, segmentSeconds, toDateTimeLocal } from "@/lib/time";
import { BottleDurationFields } from "./BottleEntrySheet";
import { DateTimeLocalField } from "./DateTimeLocalField";
import { BottleIcon, CheckIcon, ClockIcon, DiaperIcon } from "./Icons";
import { amountLabels, appCopy, consistencyLabels, recordCopy, stoolColorLabels, type EventMaps } from "./record-display";

type BreastSegmentDraft = { id: string; side: "LEFT" | "RIGHT"; minutes: string; seconds: string };

export function EditRecordSheet({
  event,
  babies,
  locale,
  maps,
  onClose,
  onSave,
  onDelete,
}: {
  event: CareEvent | null;
  babies: Baby[];
  locale: Locale;
  maps: EventMaps;
  onClose: () => void;
  onSave: (input: UpdateEventInput) => Promise<void>;
  onDelete: (eventId: string) => Promise<void>;
}) {
  const feeding = event ? maps.feeding.get(event.id) : undefined;
  const diaper = event ? maps.diapers.get(event.id) : undefined;
  const storedBreastSegments = event ? maps.segments.get(event.id) ?? [] : [];
  const [babyId, setBabyId] = useState(event?.babyId ?? "");
  const [occurredAt, setOccurredAt] = useState(event ? toDateTimeLocal(event.occurredAt) : "");
  const [note, setNote] = useState(event?.note ?? "");
  const [amountKnown, setAmountKnown] = useState(feeding?.amountKnown ?? true);
  const [milkType, setMilkType] = useState<MilkType>(feeding?.milkType ?? "FORMULA");
  const [consumedMl, setConsumedMl] = useState(feeding?.consumedMl?.toString() ?? "");
  const [offeredMl, setOfferedMl] = useState(feeding?.offeredMl?.toString() ?? "");
  const initialBottleDuration = bottleDurationParts(feeding?.durationSeconds);
  const [bottleMinutes, setBottleMinutes] = useState(initialBottleDuration.minutes);
  const [bottleSeconds, setBottleSeconds] = useState(initialBottleDuration.seconds);
  const [hasUrine, setHasUrine] = useState(diaper?.hasUrine ?? false);
  const [hasStool, setHasStool] = useState(diaper?.hasStool ?? false);
  const [urineAmount, setUrineAmount] = useState<DiaperAmount | "">(diaper?.urineAmount ?? "");
  const [stoolAmount, setStoolAmount] = useState<DiaperAmount | "">(diaper?.stoolAmount ?? "");
  const [stoolColor, setStoolColor] = useState<StoolColor | "">(diaper?.stoolColor ?? "");
  const [stoolConsistency, setStoolConsistency] = useState<StoolConsistency | "">(diaper?.stoolConsistency ?? "");
  const [breastSegments, setBreastSegments] = useState<BreastSegmentDraft[]>(() => storedBreastSegments.map((segment) => {
    const duration = segmentSeconds(segment);
    return { id: segment.id, side: segment.side, minutes: String(Math.floor(duration / 60)), seconds: String(duration % 60) };
  }));
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [moveConfirmed, setMoveConfirmed] = useState(false);
  const [error, setError] = useState("");
  if (!event) return null;
  const isBottle = feeding?.method === "BOTTLE";
  const isBreast = feeding?.method === "BREAST";
  const isActiveBreast = isBreast && event.endedAt === null;

  function updateBreastSegment(id: string, patch: Partial<BreastSegmentDraft>) {
    setBreastSegments((segments) => segments.map((segment) => segment.id === id ? { ...segment, ...patch } : segment));
  }

  function addBreastSegment() {
    const previousSide = breastSegments.at(-1)?.side ?? "RIGHT";
    setBreastSegments((segments) => [...segments, { id: crypto.randomUUID(), side: previousSide === "LEFT" ? "RIGHT" : "LEFT", minutes: "0", seconds: "0" }]);
  }

  async function save() {
    const iso = fromDateTimeLocal(occurredAt);
    if (new Date(iso).getTime() > Date.now() + 300_000) { setError(locale === "ko" ? "현재보다 5분 넘게 미래인 시각은 저장할 수 없어요." : "現在より5分以上先の時刻は保存できません。"); return; }
    if (babyId !== event!.babyId && !moveConfirmed) { setMoveConfirmed(true); setError(locale === "ko" ? "다른 아이의 기록으로 옮길까요? 저장을 한 번 더 눌러 확인해주세요." : "別の赤ちゃんの記録に移しますか？もう一度保存してください。"); return; }
    if (event!.eventType === "DIAPER" && !hasUrine && !hasStool) { setError(locale === "ko" ? "소변이나 대변 중 하나는 선택해야 해요." : "おしっこかうんちのどちらかを選択してください。"); return; }
    if (isBottle && amountKnown && (consumedMl === "" || Number(consumedMl) < 0)) { setError(locale === "ko" ? "먹은 양을 입력해주세요." : "飲んだ量を入力してください。"); return; }
    const bottleDuration = bottleDurationFromParts(bottleMinutes, bottleSeconds);
    if (isBottle && !bottleDuration.valid) { setError(locale === "ko" ? "걸린 시간은 1초 이상 6시간 이내로 입력해주세요." : "かかった時間は1秒以上6時間以内で入力してください。"); return; }
    const parsedBreastSegments = breastSegments.map((segment) => ({
      side: segment.side,
      minutes: Number(segment.minutes),
      seconds: Number(segment.seconds),
    }));
    if (isBreast && !isActiveBreast && (parsedBreastSegments.length === 0 || parsedBreastSegments.some((segment) => !Number.isInteger(segment.minutes) || !Number.isInteger(segment.seconds) || segment.minutes < 0 || segment.seconds < 0 || segment.seconds > 59 || segment.minutes * 60 + segment.seconds < 1))) {
      setError(locale === "ko" ? "각 수유 구간은 1초 이상이며 초는 0~59 사이여야 해요." : "各授乳区間は1秒以上、秒は0〜59で入力してください。");
      return;
    }
    await onSave({ eventId: event!.id, babyId, occurredAt: iso, note: note.trim() || null, breast: isBreast && !isActiveBreast ? { segments: parsedBreastSegments.map((segment) => ({ side: segment.side, durationSeconds: segment.minutes * 60 + segment.seconds })) } : undefined, bottle: isBottle ? { consumedMl: amountKnown ? Number(consumedMl) : null, amountKnown, offeredMl: offeredMl === "" ? null : Number(offeredMl), milkType, durationSeconds: bottleDuration.value } : undefined, diaper: event!.eventType === "DIAPER" ? { hasUrine, hasStool, urineAmount: urineAmount || null, stoolAmount: stoolAmount || null, stoolColor: stoolColor || null, stoolConsistency: stoolConsistency || null } : undefined });
  }

  return (
    <div className="entry-backdrop" onMouseDown={onClose}><section className="entry-sheet edit-sheet" role="dialog" aria-modal="true" aria-labelledby="edit-title" tabIndex={-1} onMouseDown={(interaction) => interaction.stopPropagation()}><span className="entry-sheet-handle" aria-hidden="true" /><button className="entry-close" onClick={onClose}>{appCopy[locale].close}</button><div className="entry-heading"><span className="entry-icon">{event.eventType === "DIAPER" ? <DiaperIcon /> : isBottle ? <BottleIcon /> : <ClockIcon />}</span><div><h2 id="edit-title">{appCopy[locale].edit}</h2><p>{recordCopy(event, locale, maps).detail}</p></div></div>
      <div className="edit-form">
        <label><span>{locale === "ko" ? "아이" : "赤ちゃん"}</span><select value={babyId} onChange={(change) => { setBabyId(change.target.value); setMoveConfirmed(false); }}>{babies.map((baby) => <option key={baby.id} value={baby.id}>{baby.displayName}</option>)}</select></label>
        <DateTimeLocalField label={appCopy[locale].occurredAt} value={occurredAt} onChange={setOccurredAt} />
        {isBreast && !isActiveBreast && (
          <section className="breast-segment-editor" aria-labelledby="breast-segment-title">
            <div className="segment-editor-heading">
              <div><strong id="breast-segment-title">{locale === "ko" ? "수유 구간" : "授乳区間"}</strong><span>{locale === "ko" ? "시작을 늦게 눌렀다면 시각과 구간 시간을 함께 고쳐주세요. 일시정지 간격은 유지돼요." : "開始が遅れた場合は、時刻と区間時間を一緒に修正してください。一時停止の間隔は維持されます。"}</span></div>
              <button type="button" onClick={addBreastSegment}>{locale === "ko" ? "구간 추가" : "区間を追加"}</button>
            </div>
            <div className="segment-edit-list">
              {breastSegments.map((segment, index) => (
                <div className="segment-edit-row" key={segment.id}>
                  <div className="segment-edit-index"><strong>{locale === "ko" ? `구간 ${index + 1}` : `区間 ${index + 1}`}</strong>{breastSegments.length > 1 && <button type="button" onClick={() => setBreastSegments((segments) => segments.filter((item) => item.id !== segment.id))}>{locale === "ko" ? "삭제" : "削除"}</button>}</div>
                  <div className="segment-edit-controls">
                    <label><span>{locale === "ko" ? "방향" : "側"}</span><select aria-label={locale === "ko" ? `${index + 1}번째 구간 방향` : `${index + 1}番目の区間の側`} value={segment.side} onChange={(change) => updateBreastSegment(segment.id, { side: change.target.value as "LEFT" | "RIGHT" })}><option value="LEFT">{appCopy[locale].left}</option><option value="RIGHT">{appCopy[locale].right}</option></select></label>
                    <label><span>{locale === "ko" ? "분" : "分"}</span><input aria-label={locale === "ko" ? `${index + 1}번째 구간 분` : `${index + 1}番目の区間の分`} type="number" min="0" step="1" inputMode="numeric" value={segment.minutes} onChange={(change) => updateBreastSegment(segment.id, { minutes: change.target.value })} /></label>
                    <label><span>{locale === "ko" ? "초" : "秒"}</span><input aria-label={locale === "ko" ? `${index + 1}번째 구간 초` : `${index + 1}番目の区間の秒`} type="number" min="0" max="59" step="1" inputMode="numeric" value={segment.seconds} onChange={(change) => updateBreastSegment(segment.id, { seconds: change.target.value })} /></label>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
        {isActiveBreast && <p className="form-guidance">{locale === "ko" ? "진행 중인 수유는 종료한 뒤 구간 시간을 수정할 수 있어요." : "進行中の授乳は、終了後に区間時間を編集できます。"}</p>}
        {isBottle && <><fieldset className="milk-type-choice"><legend>{appCopy[locale].milkType}</legend><div><button type="button" className={milkType === "FORMULA" ? "active" : ""} aria-pressed={milkType === "FORMULA"} onClick={() => setMilkType("FORMULA")}>{appCopy[locale].formula}</button><button type="button" className={milkType === "EXPRESSED_BREAST_MILK" ? "active" : ""} aria-pressed={milkType === "EXPRESSED_BREAST_MILK"} onClick={() => setMilkType("EXPRESSED_BREAST_MILK")}>{appCopy[locale].expressedMilk}</button></div></fieldset><label><span>{locale === "ko" ? "실제 섭취량" : "実際の摂取量"}</span><span className="amount-input-wrap"><input type="number" min="0" step="1" disabled={!amountKnown} value={amountKnown ? consumedMl : ""} onChange={(change) => setConsumedMl(change.target.value)} /><b>ml</b></span></label><button className={`unknown-amount${!amountKnown ? " active" : ""}`} onClick={() => setAmountKnown(!amountKnown)}><span>{!amountKnown && <CheckIcon />}</span>{appCopy[locale].amountUnknown}</button><label><span>{locale === "ko" ? "준비한 양 · 선택" : "用意した量・任意"}</span><span className="amount-input-wrap"><input type="number" min="0" step="1" value={offeredMl} onChange={(change) => setOfferedMl(change.target.value)} /><b>ml</b></span></label><BottleDurationFields locale={locale} minutes={bottleMinutes} setMinutes={setBottleMinutes} seconds={bottleSeconds} setSeconds={setBottleSeconds} /></>}
        {event.eventType === "DIAPER" && <><div className="check-grid"><button className={hasUrine ? "active" : ""} onClick={() => setHasUrine(!hasUrine)}><span>{hasUrine && <CheckIcon />}</span>{appCopy[locale].urine}</button><button className={hasStool ? "active" : ""} onClick={() => setHasStool(!hasStool)}><span>{hasStool && <CheckIcon />}</span>{appCopy[locale].stool}</button></div>{hasUrine && <label><span>{locale === "ko" ? "소변 양" : "おしっこの量"}</span><select value={urineAmount} onChange={(change) => setUrineAmount(change.target.value as DiaperAmount | "")}><option value="">{locale === "ko" ? "선택 안 함" : "未選択"}</option>{Object.entries(amountLabels).map(([value, label]) => <option key={value} value={value}>{label[locale]}</option>)}</select></label>}{hasStool && <><label><span>{locale === "ko" ? "대변 양" : "うんちの量"}</span><select value={stoolAmount} onChange={(change) => setStoolAmount(change.target.value as DiaperAmount | "")}><option value="">{locale === "ko" ? "선택 안 함" : "未選択"}</option>{Object.entries(amountLabels).map(([value, label]) => <option key={value} value={value}>{label[locale]}</option>)}</select></label><label><span>{locale === "ko" ? "대변 색상" : "うんちの色"}</span><select value={stoolColor} onChange={(change) => setStoolColor(change.target.value as StoolColor | "")}><option value="">{locale === "ko" ? "선택 안 함" : "未選択"}</option>{Object.entries(stoolColorLabels).map(([value, label]) => <option key={value} value={value}>{label[locale]}</option>)}</select></label><label><span>{locale === "ko" ? "대변 상태" : "うんちの状態"}</span><select value={stoolConsistency} onChange={(change) => setStoolConsistency(change.target.value as StoolConsistency | "")}><option value="">{locale === "ko" ? "선택 안 함" : "未選択"}</option>{Object.entries(consistencyLabels).map(([value, label]) => <option key={value} value={value}>{label[locale]}</option>)}</select></label></>}</>}
        <label><span>{locale === "ko" ? "메모 · 선택" : "メモ・任意"}</span><textarea rows={2} value={note} onChange={(change) => setNote(change.target.value)} /></label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="entry-submit" onClick={() => void save()}>{moveConfirmed ? (locale === "ko" ? "아이 변경하고 저장" : "移動して保存") : (locale === "ko" ? "수정 내용 저장" : "変更を保存")}</button>
      {!deleteConfirm ? <button className="delete-record" onClick={() => setDeleteConfirm(true)}>{locale === "ko" ? "기록 삭제" : "記録を削除"}</button> : <div className="delete-confirm"><span>{locale === "ko" ? "이 기록을 삭제할까요?" : "この記録を削除しますか？"}</span><button onClick={() => setDeleteConfirm(false)}>{locale === "ko" ? "취소" : "キャンセル"}</button><button onClick={() => void onDelete(event.id)}>{locale === "ko" ? "삭제" : "削除"}</button></div>}
    </section></div>
  );
}
