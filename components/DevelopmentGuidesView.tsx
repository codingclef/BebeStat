"use client";

import { useEffect, useRef, useState } from "react";
import type { Baby, Locale } from "@/lib/domain";
import { readDismissedDevelopmentGuides, saveDismissedDevelopmentGuides } from "@/lib/device-preferences";
import {
  DEVELOPMENT_CONTENT_VERSION,
  DEVELOPMENT_STAGES,
  babyCalendarAgeDays,
  developmentGuideDismissalKey,
  developmentGuidesForStage,
  developmentSource,
  developmentStageForAge,
  homeDevelopmentGuide,
  type DevelopmentGuide,
  type DevelopmentGuideCategory,
  type DevelopmentStageId,
} from "@/lib/development-guides";
import { babyAgeLabel, localDateKey } from "@/lib/time";
import { ArrowLeftIcon, ChevronIcon, SproutIcon } from "./Icons";

const categoryLabels: Record<DevelopmentGuideCategory, Record<Locale, string>> = {
  CONNECTION: { ko: "교감", ja: "ふれあい" },
  SENSES: { ko: "보고 듣기", ja: "見る・聞く" },
  MOVEMENT: { ko: "몸 움직임", ja: "からだ" },
  PLAY: { ko: "놀이", ja: "あそび" },
};

export function DevelopmentTipCard({ baby, locale, now, onOpen }: { baby: Baby; locale: Locale; now: number; onOpen: (guide: DevelopmentGuide) => void }) {
  const today = localDateKey(now);
  const [dismissals, setDismissals] = useState<{ date: string; keys: string[] }>(() => {
    if (typeof window === "undefined") return { date: today, keys: [] };
    const currentVersionPrefix = `${DEVELOPMENT_CONTENT_VERSION}:`;
    return { date: today, keys: readDismissedDevelopmentGuides(window.localStorage, today).filter((key) => key.startsWith(currentVersionPrefix)) };
  });
  const dismissedGuideKeys = dismissals.date === today ? dismissals.keys : [];
  const guide = homeDevelopmentGuide(baby, now, dismissedGuideKeys);
  if (!guide) return null;
  const text = guide.copy[locale];

  function dismissGuide() {
    const next = [...dismissedGuideKeys, developmentGuideDismissalKey(guide!)];
    setDismissals({ date: today, keys: next });
    saveDismissedDevelopmentGuides(window.localStorage, today, next);
  }

  return <section className="home-guide-section" aria-labelledby="home-guide-title">
    <button className="home-guide-card" type="button" onClick={() => onOpen(guide)}>
      <span className="home-guide-kicker"><SproutIcon />{locale === "ko" ? "지금 함께 해볼까요?" : "今、一緒にやってみませんか？"}</span>
      <strong id="home-guide-title">{text.title}</strong>
      <small>{text.summary}</small>
      <span className="home-guide-link">{locale === "ko" ? "방법과 안전 안내 보기" : "方法と安全のポイントを見る"}<ChevronIcon /></span>
    </button>
    <button className="home-guide-dismiss" type="button" onClick={dismissGuide}>{locale === "ko" ? "오늘은 이 내용 그만 보기" : "今日はこの内容を表示しない"}</button>
  </section>;
}

export function DevelopmentGuidesView({ baby, locale, now, initialGuide, onBack }: { baby: Baby; locale: Locale; now: number; initialGuide: DevelopmentGuide | null; onBack: () => void }) {
  const ageDays = babyCalendarAgeDays(baby, now);
  const currentStage = developmentStageForAge(ageDays);
  const initialStageId = initialGuide?.stageId ?? currentStage?.id ?? DEVELOPMENT_STAGES.at(-1)!.id;
  const [selection, setSelection] = useState<{ babyId: string; stageId: DevelopmentStageId }>({ babyId: baby.id, stageId: initialStageId });
  const [targetGuideId, setTargetGuideId] = useState(initialGuide?.id ?? null);
  const selectedStageId = selection.babyId === baby.id ? selection.stageId : initialStageId;
  const selectedStageIndex = DEVELOPMENT_STAGES.findIndex((stage) => stage.id === selectedStageId);
  const selectedStage = DEVELOPMENT_STAGES[selectedStageIndex];
  const guides = developmentGuidesForStage(selectedStage.id);

  function selectStage(stageId: DevelopmentStageId) {
    setSelection({ babyId: baby.id, stageId });
    setTargetGuideId(null);
  }

  return <div className="screen development-screen">
    <header className="development-header">
      <button className="icon-button" type="button" aria-label={locale === "ko" ? "이전 화면" : "前の画面"} onClick={onBack}><ArrowLeftIcon /></button>
      <div><p>{baby.displayName} · {babyAgeLabel(baby, locale, new Date(now))}</p><h1>{locale === "ko" ? "성장·놀이" : "成長・あそび"}</h1></div>
    </header>

    <p className="development-intro">{locale === "ko" ? "지금 할 수 있는 만큼만, 아기의 표정과 반응을 보며 가볍게 해보세요." : "今できる分だけ、赤ちゃんの表情や反応を見ながら気軽に試してみましょう。"}</p>

    {!currentStage && <p className="development-age-notice">{locale === "ko" ? "현재 연령에 맞는 새 콘텐츠를 준비하고 있어요. 아래에서 이전 시기의 팁을 살펴볼 수 있어요." : "現在の月齢に合う新しい内容を準備中です。下から以前の時期のヒントを確認できます。"}</p>}

    <section className="development-stage-picker" aria-labelledby="development-stage-title">
      <span id="development-stage-title">{locale === "ko" ? "살펴볼 시기" : "見る時期"}</span>
      <div>
        <button type="button" disabled={selectedStageIndex === 0} aria-label={locale === "ko" ? "이전 시기" : "前の時期"} onClick={() => selectStage(DEVELOPMENT_STAGES[selectedStageIndex - 1].id)}><ArrowLeftIcon /></button>
        <select value={selectedStage.id} onChange={(event) => selectStage(event.target.value as DevelopmentStageId)}>
          {DEVELOPMENT_STAGES.map((stage) => <option key={stage.id} value={stage.id}>{stage.label[locale]}{stage.id === currentStage?.id ? (locale === "ko" ? " · 지금" : "・現在") : ""}</option>)}
        </select>
        <button type="button" disabled={selectedStageIndex === DEVELOPMENT_STAGES.length - 1} aria-label={locale === "ko" ? "다음 시기" : "次の時期"} onClick={() => selectStage(DEVELOPMENT_STAGES[selectedStageIndex + 1].id)}><ArrowLeftIcon /></button>
      </div>
    </section>

    <section className="development-guide-list" aria-label={selectedStage.label[locale]}>
      {guides.map((guide) => <DevelopmentGuideItem key={guide.id} guide={guide} locale={locale} defaultOpen={guide.id === targetGuideId} />)}
    </section>

    <footer className="development-footer">
      <p>{locale === "ko" ? "이 내용은 놀이 아이디어이며 발달 평가나 의료적 판단이 아니에요. 아기가 싫어하거나 불편해 보이면 중단하고, 건강상 특이사항이 있으면 담당 의료진과 상의해주세요." : "この内容はあそびのヒントであり、発達評価や医学的な判断ではありません。嫌がったり不快そうな時は中止し、健康上の配慮がある場合は担当医へ相談してください。"}</p>
      <p>{locale === "ko" ? "이른둥이는 알맞은 시기가 달라질 수 있어요. 교정 연령 적용은 담당 의료진과 확인해주세요." : "早産の場合は、合う時期が異なることがあります。修正月齢の扱いは担当医へ確認してください。"}</p>
      <small>{locale === "ko" ? `콘텐츠 ${DEVELOPMENT_CONTENT_VERSION} · 출처 확인일은 각 항목에 표시` : `コンテンツ ${DEVELOPMENT_CONTENT_VERSION}・出典確認日は各項目に表示`}</small>
    </footer>
  </div>;
}

function DevelopmentGuideItem({ guide, locale, defaultOpen }: { guide: DevelopmentGuide; locale: Locale; defaultOpen: boolean }) {
  const text = guide.copy[locale];
  const sources = guide.sourceIds.map(developmentSource).filter((source) => source !== null);
  const summaryRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!defaultOpen) return;
    summaryRef.current?.focus({ preventScroll: true });
    summaryRef.current?.scrollIntoView({ block: "start" });
  }, [defaultOpen]);

  return <details className="development-guide" open={defaultOpen}>
    <summary ref={summaryRef}>
      <span className="development-guide-category">{categoryLabels[guide.category][locale]}</span>
      <strong>{text.title}</strong>
      <small>{text.summary}</small>
      <ChevronIcon />
    </summary>
    <div className="development-guide-body">
      <ol>{text.steps.map((step) => <li key={step}>{step}</li>)}</ol>
      <section className="development-safety" aria-label={locale === "ko" ? "안전 안내" : "安全のポイント"}>
        <strong>{locale === "ko" ? "안전하게 해요" : "安全のポイント"}</strong>
        <ul>{text.safetyNotes.map((note) => <li key={note}>{note}</li>)}</ul>
      </section>
      <div className="development-sources">
        <strong>{locale === "ko" ? "근거 자료" : "参考資料"}</strong>
        {sources.map((source) => <a key={source.id} href={source.url} target="_blank" rel="noreferrer"><span>{source.organization}</span>{source.title[locale]}</a>)}
        <small>{locale === "ko" ? `출처 확인 ${formatReviewDate(guide.sourceCheckedAt, locale)} · 다음 검토 ${formatReviewDate(guide.nextReviewAt, locale)}` : `出典確認 ${formatReviewDate(guide.sourceCheckedAt, locale)}・次回確認 ${formatReviewDate(guide.nextReviewAt, locale)}`}</small>
      </div>
    </div>
  </details>;
}

function formatReviewDate(value: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(`${value}T00:00:00`));
}
