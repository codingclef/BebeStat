"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@/lib/domain";
import { outfitFeedbackKey, readOutfitFeedback, type OutfitDirection, type OutfitFeedback } from "@/lib/outfit-feedback";
import { outfitModes, type OutfitMode } from "@/lib/outfits";
import styles from "./OutfitCard.module.css";

export const outfitFeedbackCopy = {
  ko: {
    title: "후기 남기기", hot: "더워 보였어요", okay: "괜찮았어요", cold: "추워 보였어요", proposal: "추천을 조정해 볼까요?",
    scenes: { home: "집에서", out: "외출", sleep: "잠잘 때" },
    sheetTitle: { home: "실내 추천 조정", out: "외출 추천 조정", sleep: "수면 복장 조정" },
    item: { home: "입는 옷을", out: "겉옷을", sleep: "잠옷을" },
    observed: { lighter: "더워", warmer: "추워" },
    direction: { lighter: "가볍게", warmer: "따뜻하게" },
    accept: "추천에 반영", decline: "기본 추천 유지", close: "닫기",
    settings: "복장 추천 설정", default: "기본 추천을 사용 중이에요.", reset: "기본 추천으로 되돌리기",
    failed: "이 기기에 저장하지 못했어요. 다시 시도해주세요.", stale: "현재 조건이 달라졌어요. 복장 추천을 다시 확인해주세요.",
  },
  ja: {
    title: "着せたあとの感想", hot: "暑そうだった", okay: "ちょうどよかった", cold: "寒そうだった", proposal: "おすすめを調整しますか？",
    scenes: { home: "おうち", out: "おでかけ", sleep: "ねんね" },
    sheetTitle: { home: "おうちの服装を調整", out: "おでかけの服装を調整", sleep: "ねんねの服装を調整" },
    item: { home: "服", out: "上着", sleep: "パジャマ" },
    observed: { lighter: "暑", warmer: "寒" },
    direction: { lighter: "薄着で", warmer: "暖かめに" },
    accept: "おすすめに反映", decline: "標準のおすすめを使う", close: "閉じる",
    settings: "服装のおすすめ設定", default: "標準のおすすめを使用中です。", reset: "標準のおすすめに戻す",
    failed: "端末に保存できませんでした。もう一度お試しください。", stale: "条件が変わりました。服装のおすすめを確認してください。",
  },
};

export function useOutfitFeedback(scopeId: string, babyId: string) {
  const key = outfitFeedbackKey(scopeId, babyId);
  const [saved, setSaved] = useState<{ key: string; value: OutfitFeedback } | null>(null);

  useEffect(() => {
    function refresh(event?: StorageEvent) {
      if (event && event.key !== key && event.key !== null) return;
      try { setSaved({ key, value: readOutfitFeedback(window.localStorage, key, Date.now()) }); }
      catch { setSaved({ key, value: {} }); }
    }
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [key]);

  function update(change: (value: OutfitFeedback, now: number) => OutfitFeedback | null) {
    try {
      const storage = window.localStorage;
      const now = Date.now();
      const value = readOutfitFeedback(storage, key, now);
      const next = change(value, now);
      if (!next) {
        setSaved({ key, value });
        return "stale";
      }
      if (Object.keys(next).length) storage.setItem(key, JSON.stringify(next));
      else storage.removeItem(key);
      setSaved({ key, value: next });
      return "saved";
    } catch {
      return "failed";
    }
  }

  return { feedback: saved?.key === key ? saved.value : {}, update };
}

export type OutfitProposal = {
  scopeId: string; babyId: string; mode: OutfitMode; direction: OutfitDirection;
  decide: (accept: boolean) => void; restoreFocus: () => void;
};

export function OutfitProposalSheet({ proposal, locale, onClose }: { proposal: OutfitProposal; locale: Locale; onClose: () => void }) {
  const t = outfitFeedbackCopy[locale];
  const { mode, direction } = proposal;
  const description = locale === "ko"
    ? `비슷한 조건에서 ${t.observed[direction]} 보였다는 후기가 여러 번 있었어요. 다음부터 ${t.item[mode]} 조금 더 ${t.direction[direction]} 추천할까요?`
    : `似た条件で${t.observed[direction]}そうだったという感想が続きました。次から${t.item[mode]}のおすすめを少し${t.direction[direction]}調整しますか？`;
  return <div className="entry-backdrop" onMouseDown={onClose}>
    <section className={`entry-sheet ${styles.proposalSheet}`} role="dialog" aria-modal="true" aria-labelledby="outfit-proposal-title" aria-describedby="outfit-proposal-description" tabIndex={-1}
      onMouseDown={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <span className="entry-sheet-handle" aria-hidden="true" />
      <button className="entry-close" type="button" onClick={onClose}>{t.close}</button>
      <h2 id="outfit-proposal-title">{t.sheetTitle[mode]}</h2>
      <p id="outfit-proposal-description">{description}</p>
      <div className={styles.actions}>
        <button className={styles.primary} type="button" onClick={() => { proposal.decide(true); onClose(); }}>{t.accept}</button>
        <button type="button" onClick={() => { proposal.decide(false); onClose(); }}>{t.decline}</button>
      </div>
    </section>
  </div>;
}

export function OutfitFeedbackSettings({ locale, scopeId, babyId }: { locale: Locale; scopeId: string; babyId: string }) {
  const t = outfitFeedbackCopy[locale];
  const { feedback, update } = useOutfitFeedback(scopeId, babyId);
  const [failed, setFailed] = useState(false);
  const modes = outfitModes.filter((mode) => feedback[mode]?.adjustment);
  return <section className="setting-section" aria-labelledby="outfit-feedback-settings">
    <div className="setting-copy">
      <strong id="outfit-feedback-settings" tabIndex={-1}>{t.settings}</strong>
      {!modes.length && <span>{t.default}</span>}
    </div>
    {modes.map((mode) => <div key={mode} className={styles.adjustmentSetting}>
      <span>{locale === "ko" ? `${t.scenes[mode]} · ${t.direction[feedback[mode]!.adjustment!.direction]} 추천` : `${t.scenes[mode]}・${t.direction[feedback[mode]!.adjustment!.direction]}おすすめ`}</span>
      <button className={styles.areaButton} type="button" onClick={() => {
        const result = update((value) => { delete value[mode]; return value; });
        setFailed(result !== "saved");
        if (result === "saved") document.getElementById("outfit-feedback-settings")?.focus();
      }}>{t.reset}</button>
    </div>)}
    {failed && <p role="alert" className={styles.note}>{t.failed}</p>}
  </section>;
}
