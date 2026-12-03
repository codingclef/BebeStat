import { useRef } from "react";
import type { Locale, SleepKind } from "@/lib/domain";
import { sleepKindLabel, sleepKinds } from "@/lib/sleep-kind";

export function SleepKindButtons({ locale, automatic, manual, onSelect }: {
  locale: Locale;
  automatic: SleepKind | null;
  manual: SleepKind | null;
  onSelect: (kind: SleepKind | null) => void;
}) {
  const automaticButton = useRef<HTMLButtonElement>(null);
  const current = manual ?? automatic;
  return <>
    <div className="sleep-kind-buttons" role="group" aria-label={locale === "ko" ? "수면 분류" : "睡眠の分類"}>
      {sleepKinds.map((kind) => <button key={kind} ref={kind === (automatic ?? sleepKinds[0]) ? automaticButton : undefined} type="button" aria-pressed={kind === current} onClick={() => onSelect(kind)}>{sleepKindLabel(kind, locale)}</button>)}
    </div>
    {manual && <button className="text-action sleep-kind-reset" type="button" onClick={() => {
      automaticButton.current?.focus();
      onSelect(null);
    }}>{locale === "ko" ? "자동 분류로 되돌리기" : "自動分類に戻す"}</button>}
  </>;
}
