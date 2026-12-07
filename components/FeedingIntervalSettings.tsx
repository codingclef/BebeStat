"use client";

import { useRef, useState } from "react";
import type { Baby, BabyFeedingInterval, FeedingIntervalChange, FeedingIntervalChanges, FeedingIntervalKind, Locale } from "@/lib/domain";
import { readSavedFeedingIntervals } from "@/lib/device-preferences";
import { feedingIntervalsForBaby, FEEDING_INTERVAL_HOURS, FEEDING_INTERVAL_KEYS, FEEDING_INTERVAL_MINUTES, formatFeedingInterval, isFeedingIntervalMinutes, MAX_FEEDING_INTERVAL_HOURS, type FeedingIntervals } from "@/lib/next-feeding";
import { ChevronIcon } from "./Icons";

const feedingIntervalFields = [
  { kind: "BREAST_MILK", ko: "모유·유축 모유", ja: "母乳・搾乳した母乳" },
  { kind: "FORMULA", ko: "분유", ja: "ミルク" },
] as const;

function FeedingIntervalField({ field, label, locale, savedMinutes, revision, saveFailed, onSave }: {
  field: keyof FeedingIntervals;
  label: string;
  locale: Locale;
  savedMinutes: number;
  revision: string | null;
  saveFailed?: boolean;
  onSave: (change: FeedingIntervalChange) => void;
}) {
  const [draft, setDraft] = useState<{ revision: string | null; from: number; minutes: number } | null>(null);
  const currentDraft = draft?.revision === revision && draft.from === savedMinutes ? draft : null;
  const displayedMinutes = currentDraft?.minutes ?? savedMinutes;
  const hours = Math.floor(displayedMinutes / 60);
  const minutes = displayedMinutes % 60;
  const atMaximum = hours === MAX_FEEDING_INTERVAL_HOURS;
  const id = `feeding-interval-${field}`;
  const showSaved = !isFeedingIntervalMinutes(savedMinutes);
  const describedBy = [atMaximum && `${id}-limit`, showSaved && `${id}-saved`, saveFailed && `${id}-error`].filter(Boolean).join(" ") || undefined;

  function change(part: "hours" | "minutes", selection: number) {
    const apply = (current: number) => {
      const nextHours = part === "hours" ? selection : Math.floor(current / 60);
      const nextMinutes = part === "minutes" ? selection : current % 60;
      return nextHours * 60 + (nextHours === MAX_FEEDING_INTERVAL_HOURS ? 0 : nextMinutes);
    };
    const value = apply(displayedMinutes);
    if (!isFeedingIntervalMinutes(value)) {
      setDraft({ revision, from: savedMinutes, minutes: value });
      return;
    }
    setDraft(null);
    onSave((latest, latestRevision) => apply(
      currentDraft?.from === latest && currentDraft.revision === latestRevision ? currentDraft.minutes : latest,
    ));
  }

  const controls = [
    { unit: locale === "ko" ? "시간" : "時間", choices: FEEDING_INTERVAL_HOURS, value: hours, onChange: (value: number) => change("hours", value) },
    { unit: locale === "ko" ? "분" : "分", choices: FEEDING_INTERVAL_MINUTES, value: minutes, onChange: (value: number) => change("minutes", value), disabled: atMaximum },
  ];

  return <div className="feeding-interval-field" role="group" aria-labelledby={`${id}-label`}>
    <span className="feeding-interval-label" id={`${id}-label`}>{label}</span>
    <div className="feeding-interval-parts">
      {controls.map(({ unit, choices, value, onChange, disabled }, index) => (
        <div className="feeding-interval-select" key={index}>
          <select
            aria-label={locale === "ko" ? `${label} ${unit}` : `${label}の${unit}`}
            aria-describedby={describedBy}
            disabled={disabled}
            value={value}
            onChange={(event) => onChange(Number(event.target.value))}
          >
            {!choices.includes(value) && <option value={value} disabled>{value}{unit}</option>}
            {choices.map((choice) => <option key={choice} value={choice}>{index === 1 ? String(choice).padStart(2, "0") : choice}{unit}</option>)}
          </select>
          {!disabled && <ChevronIcon aria-hidden="true" />}
        </div>
      ))}
    </div>
    {atMaximum && <p id={`${id}-limit`} className="feeding-interval-hint">
      {locale === "ko" ? "최대 8시간까지 설정할 수 있어요." : "最大8時間まで設定できます。"}
    </p>}
    {showSaved && <p id={`${id}-saved`} className="feeding-interval-hint">
      {locale === "ko" ? `현재 적용 중인 간격은 ${formatFeedingInterval(savedMinutes, locale)}이에요.` : `現在適用中の間隔は${formatFeedingInterval(savedMinutes, locale)}です。`}
    </p>}
    {saveFailed && <p id={`${id}-error`} role="alert">
      {locale === "ko" ? "간격을 저장하지 못했어요. 다시 선택해 주세요." : "間隔を保存できませんでした。もう一度選択してください。"}
    </p>}
  </div>;
}

type IntervalSettingsProps = {
  locale: Locale;
  intervals?: BabyFeedingInterval[];
  shared: boolean;
  notificationsConfigured: boolean;
  onSave: (babyId: string, changes: FeedingIntervalChanges) => Promise<void>;
};

export function FeedingIntervalSettings({ activeBaby, babies, ...settings }: IntervalSettingsProps & { activeBaby: Baby; babies: Baby[] }) {
  const [selectedBabyId, setSelectedBabyId] = useState(activeBaby.id);
  const [legacy] = useState(() => typeof window === "undefined" ? {} : readSavedFeedingIntervals(window.localStorage));
  const baby = babies.find(({ id }) => id === selectedBabyId) ?? activeBaby;
  const { locale, shared } = settings;

  return <section className="setting-section" aria-labelledby="feeding-interval-title">
    <div className="setting-copy">
      <strong id="feeding-interval-title">{locale === "ko" ? "다음 수유 예상 간격" : "次の授乳予想までの間隔"}</strong>
      <span>{locale === "ko"
        ? (shared ? "아이마다 간격을 정할 수 있어요. 같은 가족의 부모가 이 설정을 공유해요." : "아이마다 다음 수유 예상 간격을 정할 수 있어요.")
        : (shared ? "赤ちゃんごとに間隔を設定できます。同じ家族の保護者と設定を共有します。" : "赤ちゃんごとに次の授乳予想までの間隔を設定できます。")}</span>
    </div>
    <label className="feeding-interval-field">
      <span className="feeding-interval-label">{locale === "ko" ? "설정할 아이" : "設定する赤ちゃん"}</span>
      <span className="feeding-interval-select">
        <select value={baby.id} onChange={(event) => setSelectedBabyId(event.target.value)}>
          {babies.map(({ id, displayName }) => <option key={id} value={id}>{displayName}</option>)}
        </select>
        <ChevronIcon aria-hidden="true" />
      </span>
    </label>
    <ChildFeedingIntervals key={baby.id} {...settings} babyId={baby.id} legacy={legacy} />
  </section>;
}

function ChildFeedingIntervals({ babyId, locale, intervals, legacy, shared, notificationsConfigured, onSave }: IntervalSettingsProps & {
  babyId: string;
  legacy: Partial<FeedingIntervals>;
}) {
  type Action = FeedingIntervalKind | "import";
  const [errors, setErrors] = useState<Partial<Record<Action, "update" | "save">>>({});
  const attempts = useRef(new Map<Action, symbol>());
  const selected = intervals?.filter((interval) => interval.babyId === babyId) ?? [];
  const values = feedingIntervalsForBaby(selected, babyId);
  const offers = feedingIntervalFields.flatMap(({ kind, [locale]: label }) => {
    const minutes = legacy[FEEDING_INTERVAL_KEYS[kind]];
    const existing = selected.find((interval) => interval.kind === kind);
    return minutes !== undefined && !existing?.saved && !existing?.pending ? [{ kind, minutes, label }] : [];
  });
  const legacySummary = offers.map(({ label, minutes }) => `${label} ${formatFeedingInterval(minutes, locale)}`).join(locale === "ko" ? ", " : "、");

  async function save(action: Action, changes: FeedingIntervalChanges) {
    const attempt = Symbol();
    attempts.current.set(action, attempt);
    let error: "update" | "save" | undefined;
    try {
      await onSave(babyId, changes);
    } catch (cause) {
      error = cause instanceof Error && cause.message === "FEEDING_INTERVAL_APP_UPDATE" ? "update" : "save";
    }
    if (attempts.current.get(action) === attempt) setErrors((previous) => ({ ...previous, [action]: error }));
  }

  return <>
    {feedingIntervalFields.map(({ kind, [locale]: label }) => {
      const field = FEEDING_INTERVAL_KEYS[kind];
      const row = selected.find((interval) => interval.kind === kind);
      return <FeedingIntervalField key={kind} field={field} label={label} locale={locale} savedMinutes={values[field]}
        revision={(row?.pending ?? row?.saved)?.editId ?? null} saveFailed={errors[kind] === "save" || row?.saveFailed}
        onSave={(change) => { void save(kind, { [kind]: change }); }} />;
    })}
    {offers.length > 0 && <div className="feeding-interval-field">
      <span className="feeding-interval-hint">{locale === "ko"
        ? `이 기기의 이전 간격은 ${legacySummary}이에요.`
        : `この端末で以前使っていた間隔は、${legacySummary}です。`}</span>
      <button className="text-action" type="button" onClick={() => {
        void save("import", Object.fromEntries(offers.map(({ kind, minutes }) => [kind, minutes])));
      }}>{locale === "ko" ? "이 아이에게 이전 간격 적용" : "この赤ちゃんに以前の間隔を適用"}</button>
      {errors.import === "save" && <p role="alert">{locale === "ko" ? "간격을 저장하지 못했어요. 다시 시도해 주세요." : "間隔を保存できませんでした。もう一度お試しください。"}</p>}
    </div>}
    {Object.values(errors).includes("update") && <p className="feeding-interval-hint" role="alert">{locale === "ko"
      ? "새 수유 간격 설정을 쓰려면 열려 있는 BebeStat을 모두 닫고 다시 열어 주세요."
      : "新しい授乳間隔の設定を使うには、開いているBebeStatをすべて閉じてから開き直してください。"}</p>}
    {shared && selected.some((interval) => interval.pending) && <p className="feeding-interval-hint" role="status">{locale === "ko"
      ? (notificationsConfigured ? "이 기기에는 저장했어요. 동기화되면 다른 기기와 수유 알림에도 적용돼요." : "이 기기에는 저장했어요. 동기화되면 다른 기기에도 적용돼요.")
      : (notificationsConfigured ? "この端末に保存しました。同期後にほかの端末と授乳のお知らせにも反映されます。" : "この端末に保存しました。同期後にほかの端末にも反映されます。")}</p>}
  </>;
}
