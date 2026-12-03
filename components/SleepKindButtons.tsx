import type { Locale, SleepKind } from "@/lib/domain";
import { sleepKindLabel, sleepKinds } from "@/lib/sleep-kind";

export function SleepKindButtons({ locale, current, onSelect }: {
  locale: Locale;
  current: SleepKind | null;
  onSelect: (kind: SleepKind | null) => void;
}) {
  return <div className="sleep-kind-buttons" role="group" aria-label={locale === "ko" ? "수면 분류" : "睡眠の分類"}>
    {[null, ...sleepKinds].map((kind) => <button key={kind ?? "auto"} type="button" aria-pressed={kind === current} onClick={() => onSelect(kind)}>{sleepKindLabel(kind, locale)}</button>)}
  </div>;
}
