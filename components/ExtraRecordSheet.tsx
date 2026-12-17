"use client";

import { useState, type FormEvent } from "react";
import type { Baby, CareEvent, ExtraRecord, Locale, SupplementPreset } from "@/lib/domain";
import { nowIso } from "@/lib/domain";
import { cleanSupplementName, DUPLICATE_SUPPLEMENT_NAME, isExtraRecord, SOLID_FOOD_NOTE_MAX, SUPPLEMENT_NAME_MAX } from "@/lib/extra-record";
import { formatClock, fromDateTimeLocal, toDateTimeLocal } from "@/lib/time";
import { MAX_FUTURE_EVENT_MS } from "@/lib/care-validation";
import { lastSupplementRecordedToday, type SupplementHistory } from "@/lib/supplement-history";
import { DateTimeLocalField } from "./DateTimeLocalField";
import { SpoonIcon } from "./Icons";

const copy = {
  ko: {
    titles: { GROWTH: "키·몸무게", SUPPLEMENT: "영양제", SOLID_FOOD: "이유식・간식" },
    growthHelp: "측정한 값만 입력해요.", height: "키", weight: "몸무게", measuredAt: "측정 시각",
    givenAt: "먹인 시각", given: "먹인 영양제", now: "지금", manage: "종류 관리",
    lastRecordedToday: "오늘 마지막 기록",
    manageTitle: "영양제 종류 관리", manageHelp: "이름을 바꾸거나 목록에서 지워도 이전 기록은 그대로 남아요.",
    empty: "영양제 이름을 추가하면 다음에 바로 고를 수 있어요.", addKind: "+ 종류 추가",
    newName: "새 영양제 이름", name: "영양제 이름", add: "추가", edit: "수정",
    editRecord: "기록 수정", close: "닫기", delete: "삭제", kindDelete: "종류 삭제", cancel: "취소",
    save: "저장", record: "기록하기", saveEdit: "수정 저장", back: "기록으로 돌아가기",
    deleteHelp: "이전에 남긴 복용 기록은 그대로 남아요.", deleteRecord: "기록 삭제",
    confirmRecordDelete: "이 기록을 지울까요?", deleteAction: "삭제하기", previous: "이전 기록",
    duplicate: "이미 등록된 이름이에요.", presetChanged: "종류 목록이 바뀌었어요. 다시 선택해 주세요.",
    invalidName: "영양제 이름을 1~40자로 입력해 주세요.", remoteName: "같은 이름이 이미 등록되어 있어요. 이름을 바꾸거나 삭제해 주세요.",
    invalidTime: "날짜와 시각을 확인해 주세요.", future: "현재보다 5분 넘게 미래인 시각은 저장할 수 없어요.",
    invalidGrowth: "키는 10.0~250.0cm에서 소수점 첫째 자리, 몸무게는 0.100~99.999kg에서 셋째 자리까지 입력해 주세요.",
    updateApp: "앱 화면을 모두 닫았다가 다시 연 뒤 기록해 주세요.",
    error: "저장하지 못했어요. 다시 시도해 주세요.",
  },
  ja: {
    titles: { GROWTH: "身長・体重", SUPPLEMENT: "サプリメント", SOLID_FOOD: "離乳食・おやつ" },
    growthHelp: "測った値だけ入力してください。", height: "身長", weight: "体重", measuredAt: "測定時刻",
    givenAt: "与えた時刻", given: "与えたサプリメント", now: "今", manage: "種類を管理",
    lastRecordedToday: "今日の最後の記録",
    manageTitle: "サプリメントの種類", manageHelp: "名前を変えたり一覧から削除したりしても、過去の記録は残ります。",
    empty: "名前を追加すると、次から一覧で選べます。", addKind: "＋ 種類を追加",
    newName: "新しいサプリメント名", name: "サプリメント名", add: "追加", edit: "編集",
    editRecord: "記録を編集", close: "閉じる", delete: "削除", kindDelete: "種類を削除", cancel: "キャンセル",
    save: "保存", record: "記録する", saveEdit: "変更を保存", back: "記録に戻る",
    deleteHelp: "過去に記録した内容は残ります。", deleteRecord: "記録を削除",
    confirmRecordDelete: "この記録を削除しますか？", deleteAction: "削除する", previous: "以前の記録",
    duplicate: "同じ名前がすでに登録されています。", presetChanged: "種類の一覧が変わりました。選び直してください。",
    invalidName: "サプリメント名を1〜40文字で入力してください。", remoteName: "同じ名前が登録されています。編集または削除してください。",
    invalidTime: "日時を確認してください。", future: "現在より5分以上先の時刻は保存できません。",
    invalidGrowth: "身長は10.0〜250.0cmで小数第1位まで、体重は0.100〜99.999kgで小数第3位まで入力してください。",
    updateApp: "アプリの画面をすべて閉じて開き直してから記録してください。",
    error: "保存できませんでした。もう一度お試しください。",
  },
} as const;

const solidFoodCopy = {
  ko: {
    given: "먹인 이유식・간식", manageTitle: "이유식・간식 종류 관리",
    empty: "이유식・간식 이름을 추가하면 다음에 바로 고를 수 있어요.",
    newName: "새 이유식・간식 이름", name: "이유식・간식 이름", nameExample: "예: 단호박 퓌레",
    invalidName: "이유식・간식 이름을 1~40자로 입력해 주세요.", deleteHelp: "이전에 남긴 이유식・간식 기록은 그대로 남아요.",
    memo: "메모", memoExample: "예: 3숟가락, 잘 먹었어요",
  },
  ja: {
    given: "食べた離乳食・おやつ", manageTitle: "離乳食・おやつの種類",
    empty: "離乳食・おやつの名前を追加すると、次から一覧で選べます。",
    newName: "新しい離乳食・おやつの名前", name: "離乳食・おやつの名前", nameExample: "例: かぼちゃペースト",
    invalidName: "離乳食・おやつの名前を1〜40文字で入力してください。", deleteHelp: "過去の離乳食・おやつの記録は残ります。",
    memo: "メモ", memoExample: "例: 3さじ、よく食べた",
  },
} as const;

export function extraRecordTitle(kind: ExtraRecord["kind"], locale: Locale) {
  return copy[locale].titles[kind];
}

export function extraRecordValue(extra: ExtraRecord | undefined) {
  if (!extra) return "—";
  if (extra.kind !== "GROWTH") return extra.name;
  return [
    extra.heightMm === null ? null : `${extra.heightMm / 10} cm`,
    extra.weightG === null ? null : `${extra.weightG / 1000} kg`,
  ].filter(Boolean).join(" · ");
}

export function ExtraRecordIcon({ kind }: { kind: ExtraRecord["kind"] }) {
  if (kind === "SOLID_FOOD") return <SpoonIcon />;
  return <i aria-hidden="true" className={kind === "SUPPLEMENT" ? "supplement-glyph" : "growth-glyph"} />;
}

function parseMeasurement(value: string, factor: number, precision: RegExp) {
  if (value === "") return null;
  return precision.test(value) ? Math.round(Number(value) * factor) : NaN;
}

type Props = {
  locale: Locale;
  baby: Baby;
  kind: ExtraRecord["kind"];
  record?: CareEvent;
  supplementHistory?: SupplementHistory;
  presets: SupplementPreset[];
  blockedPresetIds: string[];
  onClose: () => void;
  onSave: (extra: ExtraRecord, occurredAt: string, presetId: string | undefined, note: string | null) => Promise<void>;
  onPreset: (babyId: string, name: string, presetId?: string, archive?: boolean, solidFood?: boolean) => Promise<SupplementPreset>;
  onDelete?: () => Promise<void>;
};

export function ExtraRecordSheet({ locale, baby, kind, record, supplementHistory, presets, blockedPresetIds, onClose, onSave, onPreset, onDelete }: Props) {
  const solidFood = kind === "SOLID_FOOD";
  const foodCopy = solidFoodCopy[locale];
  const t = solidFood ? { ...copy[locale], ...foodCopy } : copy[locale];
  const initial = record?.extra;
  const isGrowth = kind === "GROWTH";
  const originalName = initial && initial.kind !== "GROWTH" ? initial.name : "";
  const available = presets.filter((preset) => preset.babyId === baby.id && !preset.archivedAt);
  const [presetId, setPresetId] = useState<string>();
  const [historical, setHistorical] = useState(Boolean(originalName));
  const selected = available.find((preset) => preset.id === presetId && !blockedPresetIds.includes(preset.id));
  const lastSupplementAt = kind === "SUPPLEMENT" && !record && selected && supplementHistory
    ? lastSupplementRecordedToday(supplementHistory, baby, selected.name)
    : null;
  const [height, setHeight] = useState(initial?.kind === "GROWTH" && initial.heightMm !== null ? String(initial.heightMm / 10) : "");
  const [weight, setWeight] = useState(initial?.kind === "GROWTH" && initial.weightG !== null ? String(initial.weightG / 1000) : "");
  const [at, setAt] = useState(() => toDateTimeLocal(record?.occurredAt ?? new Date().toISOString()));
  const [atNow, setAtNow] = useState(!record);
  const [note, setNote] = useState(record?.note ?? "");
  const [managing, setManaging] = useState(false);
  const [editing, setEditing] = useState<SupplementPreset | null>(null);
  const [removing, setRemoving] = useState<SupplementPreset | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [newName, setNewName] = useState("");
  const [editName, setEditName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const suffix = solidFood ? "record-solid-food" : isGrowth ? "record-growth" : "record-supplement";

  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "";
      setError(code === DUPLICATE_SUPPLEMENT_NAME ? t.duplicate
        : code === "SUPPLEMENT_PRESET_CHANGED" ? t.presetChanged
        : code === "SUPPLEMENT_NAME_INVALID" ? t.invalidName
        : code === "EXTRA_RECORD_APP_UPDATE" ? t.updateApp : t.error);
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!atNow && !at) { setError(t.invalidTime); return; }
    const now = nowIso();
    const timestamp = Date.parse(atNow ? now : record && at === toDateTimeLocal(record.occurredAt)
      ? record.occurredAt : `${at}:00+09:00`);
    if (!Number.isFinite(timestamp)) { setError(t.invalidTime); return; }
    if (timestamp > Date.parse(now) + MAX_FUTURE_EVENT_MS) { setError(t.future); return; }
    const extra: ExtraRecord = isGrowth
      ? { kind, heightMm: parseMeasurement(height, 10, /^\d+(\.\d)?$/), weightG: parseMeasurement(weight, 1000, /^\d+(\.\d{1,3})?$/) }
      : { kind, name: historical ? originalName : selected?.name ?? "" };
    if (!isExtraRecord(extra, kind)) { setError(isGrowth ? t.invalidGrowth : t.presetChanged); return; }
    await perform(() => onSave(extra, new Date(timestamp).toISOString(), selected?.id, note || null));
  }

  function savePreset(event: FormEvent, preset?: SupplementPreset) {
    event.preventDefault();
    const name = cleanSupplementName(preset ? editName : newName);
    void perform(async () => {
      const saved = await onPreset(baby.id, name, preset?.id, false, solidFood);
      if (preset) setEditing(null);
      else {
        setHistorical(false);
        setPresetId(saved.id);
        setNewName("");
        setManaging(false);
      }
    });
  }

  const title = removing ? t.kindDelete : deleting ? t.deleteRecord : managing ? t.manageTitle
    : record ? `${t.editRecord} · ${t.titles[kind]}` : t.titles[kind];
  const description = removing ? t.deleteHelp : deleting ? t.confirmRecordDelete : managing
    ? locale === "ko" ? `${baby.displayName}의 ${t.titles[kind]} 선택 목록` : `${baby.displayName}の${t.titles[kind]}一覧`
    : isGrowth ? t.growthHelp : locale === "ko" ? `${baby.displayName}에게 먹인 ${t.titles[kind]} 기록해요.`
      : `${baby.displayName}に与えた${t.titles[kind]}を記録します。`;
  const errorElement = error && <p role="alert" className="form-error">{error}</p>;

  return <div className="entry-backdrop" onMouseDown={() => { if (!busy) onClose(); }}>
    <section className={`entry-sheet other-record-sheet extra-record-sheet ${suffix}`} role="dialog" aria-modal="true"
      aria-labelledby="extra-record-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
      <span className="entry-sheet-handle" aria-hidden="true" />
      <button type="button" className="entry-close" onClick={onClose} disabled={busy}>{t.close}</button>
      <div className="entry-heading"><span className="entry-icon"><ExtraRecordIcon kind={kind} /></span>
        <div><h2 id="extra-record-title">{title}</h2><p>{description}</p></div>
      </div>
      {removing ? <>
        <p className="extra-note">{locale === "ko" ? `‘${removing.name}’을 선택 목록에서 지울까요?` : `「${removing.name}」を一覧から削除しますか？`}</p>
        {errorElement}
        <button type="button" className="entry-submit" disabled={busy} onClick={() => void perform(async () => {
          await onPreset(baby.id, removing.name, removing.id, true, solidFood);
          if (presetId === removing.id) setPresetId(undefined);
          setRemoving(null);
        })}>{t.kindDelete}</button>
        <button type="button" className="extra-link extra-back" disabled={busy} onClick={() => { setError(""); setRemoving(null); }}>{t.cancel}</button>
      </> : deleting ? <>
        {errorElement}
        <button type="button" className="entry-submit" disabled={busy} onClick={() => { if (onDelete) void perform(onDelete); }}>{t.deleteAction}</button>
        <button type="button" className="extra-link extra-back" disabled={busy} onClick={() => { setDeleting(false); setError(""); }}>{t.cancel}</button>
      </> : managing ? <>
        <form className="sheet-form extra-preset-form" onSubmit={savePreset}>
          <label><span>{t.newName}</span><input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={solidFood ? foodCopy.nameExample : undefined} maxLength={SUPPLEMENT_NAME_MAX} required /></label>
          <button className="extra-choice" type="submit" disabled={busy}>{t.add}</button>
        </form>
        {errorElement}
        {available.map((preset) => editing?.id === preset.id ? <form key={preset.id} className="sheet-form extra-preset-form" onSubmit={(e) => savePreset(e, preset)}>
          <label><span>{t.name}</span><input value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={SUPPLEMENT_NAME_MAX} required /></label>
          <button className="extra-choice" type="submit" disabled={busy}>{t.save}</button>
          <button type="button" className="extra-link" onClick={() => { setEditing(null); setError(""); }}>{t.cancel}</button>
        </form> : <div className="extra-preset-row" key={preset.id}>
          <strong>{preset.name}</strong>
          <button type="button" className="extra-link" disabled={busy} aria-label={`${preset.name} · ${t.edit}`} onClick={() => { setError(""); setEditing(preset); setEditName(preset.name); }}>{t.edit}</button>
          <button type="button" className="extra-link extra-danger" disabled={busy} aria-label={`${preset.name} · ${t.delete}`} onClick={() => { setError(""); setRemoving(preset); }}>{t.delete}</button>
          {blockedPresetIds.includes(preset.id) && <small className="form-error">{t.remoteName}</small>}
        </div>)}
        <p className="extra-note">{t.manageHelp}</p>
        <button type="button" className="extra-link extra-back" disabled={busy} onClick={() => { setError(""); setEditing(null); setManaging(false); }}>{t.back}</button>
      </> : <form className="sheet-form" onSubmit={(event) => void save(event)} noValidate>
        {isGrowth ? <div className="extra-growth-fields">
          <label><span>{t.height}</span><span className="amount-input-wrap">
            <input aria-label={`${t.height} (cm)`} type="number" inputMode="decimal" step="0.1" placeholder={locale === "ko" ? "예: 62.5" : "例: 62.5"} value={height} onChange={(e) => setHeight(e.target.value)} /><b>cm</b>
          </span></label>
          <label><span>{t.weight}</span><span className="amount-input-wrap">
            <input aria-label={`${t.weight} (kg)`} type="number" inputMode="decimal" step="0.001" placeholder={locale === "ko" ? "예: 6.85" : "例: 6.85"} value={weight} onChange={(e) => setWeight(e.target.value)} /><b>kg</b>
          </span></label>
        </div> : <div>
          <div className="extra-group-heading"><strong>{t.given}</strong>
            <button type="button" className="extra-link" onClick={() => { setError(""); setManaging(true); }}>{t.manage}</button>
          </div>
          {available.length || originalName ? <div className="extra-choices" role="group" aria-label={t.given}>
            {originalName && <button type="button" className="extra-choice" aria-pressed={historical} onClick={() => { setPresetId(undefined); setHistorical(true); }}>
              {historical && <span aria-hidden="true">✓ </span>}{originalName}{available.some((preset) => preset.name === originalName) ? ` · ${t.previous}` : ""}
            </button>}
            {available.map((preset) => <button key={preset.id} type="button" className="extra-choice" aria-pressed={selected?.id === preset.id}
              disabled={blockedPresetIds.includes(preset.id)} onClick={() => { setHistorical(false); setPresetId(preset.id); setError(""); }}>{selected?.id === preset.id && <span aria-hidden="true">✓ </span>}{preset.name}</button>)}
          </div> : <>
            <p className="extra-note">{t.empty}</p>
            <button type="button" className="extra-choice" onClick={() => setManaging(true)}>{t.addKind}</button>
          </>}
          {kind === "SUPPLEMENT" && !record && <p className="extra-last-record" role="status">
            {lastSupplementAt ? `${t.lastRecordedToday} ${formatClock(lastSupplementAt, locale)}` : null}
          </p>}
        </div>}
        <DateTimeLocalField label={isGrowth ? t.measuredAt : t.givenAt} value={at}
          displayValue={atNow ? `${t.now} · ${formatClock(fromDateTimeLocal(at), locale)}` : undefined}
          onChange={(value) => { setAt(value); setAtNow(false); setError(""); }} />
        {solidFood && <label><span>{foodCopy.memo}</span>
          <textarea rows={2} maxLength={SOLID_FOOD_NOTE_MAX} value={note} placeholder={foodCopy.memoExample}
            onChange={(event) => setNote(event.target.value)} />
        </label>}
        {errorElement}
        <button type="submit" className="entry-submit" disabled={busy || (!atNow && !at) || (isGrowth ? !height && !weight : !historical && !selected)}>
          {record ? t.saveEdit : t.record}
        </button>
        {onDelete && <button type="button" className="extra-link extra-danger" disabled={busy} onClick={() => { setError(""); setDeleting(true); }}>{t.deleteRecord}</button>}
      </form>}
    </section>
  </div>;
}
