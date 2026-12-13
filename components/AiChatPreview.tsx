"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Locale } from "@/lib/domain";
import {
  LOCALE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  resolveInitialLocale,
  resolveTheme,
  type Theme,
  type ThemePreference,
} from "@/lib/device-preferences";
import { ArrowLeftIcon, ChevronIcon, PlusIcon } from "./Icons";
import styles from "./AiChatPreview.module.css";

type Scope = "GENERAL" | "CHILD";
type Screen = "scope" | "consent" | "chat" | "threads";
type Message = { id: number; role: "USER" | "ASSISTANT"; text: string };

const copy = {
  ko: {
    preview: "내부 화면 검증",
    title: "AI에게 묻기",
    intro: "육아에 관해 묻거나, 선택한 아이의 BebeStat 기록을 참고해 질문할 수 있어요.",
    general: "일반 정보로 답변",
    generalDetail: "BebeStat 기록을 불러오지 않아요",
    child: "아이 1에게 맞춰 답변",
    childDetail: "선택한 한 아이의 최신 기록만 참고해요",
    directInput: "대화에 직접 입력한 내용은 답변에 사용돼요.",
    onlineOnly: "AI 질문은 인터넷 연결이 필요해요. 기록 기능은 오프라인에서도 계속 사용할 수 있어요.",
    records: "기록으로 돌아가기",
    history: "내 대화",
    consentTitle: "AI 데이터 사용 안내",
    consentLead: "질문을 보내기 전에 이 계정의 동의가 필요해요.",
    consentOne: "AI 대화와 사용한 기록 묶음은 BebeStat에 90일간 보관돼요.",
    consentTwo: "외부 AI 제공자에 보낸 내용은 안전 점검 목적으로 최대 30일 남을 수 있어요.",
    consentThree: "다른 부모의 동의와 대화는 공유되지 않아요.",
    consentCheck: "위 내용을 확인했고 AI 기능 사용에 동의해요.",
    continue: "동의하고 계속",
    back: "뒤로",
    newThread: "새 대화",
    threadTitleGeneral: "일반 육아 질문",
    threadTitleChild: "아이 1 기록 질문",
    childMode: "아이 1에게 맞춰 답변 중",
    generalMode: "일반 정보로 답변 중",
    recordUsed: "최근 기록 사용 범위 확인 가능",
    noRecord: "BebeStat 기록 미사용",
    greetingGeneral: "궁금한 내용을 적어주세요. 이 대화에서는 BebeStat 기록을 불러오지 않아요.",
    greetingChild: "아이 1에 관해 궁금한 내용을 적어주세요. 필요한 최소 기록만 확인하는 흐름을 검증해요.",
    placeholder: "질문을 입력해주세요",
    send: "보내기",
    generating: "답변을 확인하고 있어요",
    mockGeneral: "화면 동작을 확인하기 위한 mock 응답이에요. 실제 AI에는 연결하지 않았고 BebeStat 기록도 사용하지 않았어요.",
    mockChild: "화면 동작을 확인하기 위한 mock 응답이에요. 실제 AI와 아이 기록에는 연결하지 않았어요.",
    evidence: "사용한 기록과 한계",
    evidenceTitle: "현재 내부 preview의 범위",
    evidenceBody: "실제 아이 기록, 자유 메모, 가족 정보는 읽거나 전송하지 않았어요. 운영 활성화 전에는 이 경계를 유지해요.",
    quickOne: "배변을 힘들어 보일 때 어떻게 도울 수 있을까?",
    quickTwo: "오늘 수유 기록에서 확인할 점이 있을까?",
    unavailable: "지금은 AI 질문을 보낼 수 없어요.",
    unavailableDetail: "인터넷 연결 후 다시 시도해주세요. 기존 기록 저장과 조회에는 영향이 없어요.",
    emptyThreads: "아직 저장된 대화가 없어요.",
    activeThread: "진행 중",
    archived: "보관됨",
    archive: "보관",
    restore: "복원",
    delete: "삭제",
    open: "열기",
    threadNotice: "이 화면의 대화는 새로고침하면 사라지는 내부 fixture예요.",
  },
  ja: {
    preview: "内部画面テスト",
    title: "AIに聞く",
    intro: "育児について聞いたり、選択した赤ちゃんのBebeStat記録を参考に質問できます。",
    general: "一般情報で回答",
    generalDetail: "BebeStatの記録は読み込みません",
    child: "赤ちゃん1に合わせて回答",
    childDetail: "選択した一人の最新記録だけを参考にします",
    directInput: "会話に直接入力した内容は回答に使用されます。",
    onlineOnly: "AIへの質問にはインターネット接続が必要です。記録機能はオフラインでも引き続き使えます。",
    records: "記録に戻る",
    history: "自分の会話",
    consentTitle: "AIデータ利用のご案内",
    consentLead: "質問を送る前に、このアカウントでの同意が必要です。",
    consentOne: "AI会話と参照した記録のまとまりはBebeStatに90日間保存されます。",
    consentTwo: "外部AI提供者へ送信した内容は安全確認のため最大30日残る場合があります。",
    consentThree: "もう一人の保護者の同意や会話とは共有されません。",
    consentCheck: "上記を確認し、AI機能の利用に同意します。",
    continue: "同意して続ける",
    back: "戻る",
    newThread: "新しい会話",
    threadTitleGeneral: "一般的な育児の質問",
    threadTitleChild: "赤ちゃん1の記録について",
    childMode: "赤ちゃん1に合わせて回答中",
    generalMode: "一般情報で回答中",
    recordUsed: "最近の記録の利用範囲を確認できます",
    noRecord: "BebeStat記録は未使用",
    greetingGeneral: "気になることを入力してください。この会話ではBebeStatの記録を読み込みません。",
    greetingChild: "赤ちゃん1について気になることを入力してください。必要最小限の記録だけを確認する流れを検証します。",
    placeholder: "質問を入力してください",
    send: "送信",
    generating: "回答を確認しています",
    mockGeneral: "画面動作を確認するためのmock回答です。実際のAIには接続せず、BebeStat記録も使用していません。",
    mockChild: "画面動作を確認するためのmock回答です。実際のAIや赤ちゃんの記録には接続していません。",
    evidence: "使用した記録と限界",
    evidenceTitle: "現在の内部previewの範囲",
    evidenceBody: "実際の赤ちゃんの記録、自由メモ、家族情報は読み取りも送信もしていません。本番有効化まではこの境界を維持します。",
    quickOne: "排便がつらそうなとき、どう手伝えばいい？",
    quickTwo: "今日の授乳記録で確認する点はある？",
    unavailable: "現在AIへの質問を送れません。",
    unavailableDetail: "インターネット接続後に再度お試しください。既存の記録保存と閲覧には影響しません。",
    emptyThreads: "保存された会話はまだありません。",
    activeThread: "進行中",
    archived: "保管済み",
    archive: "保管",
    restore: "復元",
    delete: "削除",
    open: "開く",
    threadNotice: "この画面の会話は再読み込みすると消える内部fixtureです。",
  },
} as const;

function initialMessage(scope: Scope, locale: Locale): Message {
  const t = copy[locale];
  return { id: 1, role: "ASSISTANT", text: scope === "CHILD" ? t.greetingChild : t.greetingGeneral };
}

export function AiChatPreview() {
  const [locale, setLocale] = useState<Locale>("ko");
  const [theme, setTheme] = useState<Theme>("light");
  const [screen, setScreen] = useState<Screen>("scope");
  const [scope, setScope] = useState<Scope>("GENERAL");
  const [consented, setConsented] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [online, setOnline] = useState(true);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [archived, setArchived] = useState(false);
  const sequence = useRef(2);
  const responseTimer = useRef<number | null>(null);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const initialize = window.setTimeout(() => {
      const localeValue = resolveInitialLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY), navigator.languages);
      const preference = (window.localStorage.getItem(THEME_STORAGE_KEY) ?? "system") as ThemePreference;
      setLocale(localeValue);
      setTheme(resolveTheme(preference === "light" || preference === "dark" ? preference : "system", media.matches));
      setOnline(navigator.onLine);
    }, 0);
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.clearTimeout(initialize);
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
      if (responseTimer.current !== null) window.clearTimeout(responseTimer.current);
    };
  }, []);

  const t = copy[locale];
  const threadTitle = scope === "CHILD" ? t.threadTitleChild : t.threadTitleGeneral;
  const hasThread = messages.length > 0;

  function cancelPendingResponse() {
    if (responseTimer.current !== null) window.clearTimeout(responseTimer.current);
    responseTimer.current = null;
    setPending(false);
  }

  function chooseScope(nextScope: Scope) {
    cancelPendingResponse();
    setScope(nextScope);
    setEvidenceOpen(false);
    if (consented) {
      setMessages([initialMessage(nextScope, locale)]);
      setArchived(false);
      setScreen("chat");
      return;
    }
    setScreen("consent");
  }

  function acceptConsent() {
    if (!consentChecked) return;
    setConsented(true);
    setMessages([initialMessage(scope, locale)]);
    setArchived(false);
    setScreen("chat");
  }

  function startNewThread() {
    cancelPendingResponse();
    setDraft("");
    setMessages([]);
    setArchived(false);
    setScreen("scope");
  }

  function sendMessage(value = draft) {
    const text = value.trim();
    if (!text || text.length > 1_500 || pending || !online || archived) return;
    setMessages((current) => [...current, { id: sequence.current++, role: "USER", text }]);
    setDraft("");
    setPending(true);
    responseTimer.current = window.setTimeout(() => {
      setMessages((current) => [...current, {
        id: sequence.current++,
        role: "ASSISTANT",
        text: scope === "CHILD" ? copy[locale].mockChild : copy[locale].mockGeneral,
      }]);
      setPending(false);
      responseTimer.current = null;
    }, 650);
  }

  return (
    <main className={`prototype-root ${styles.shell}`} data-theme={theme} data-testid="ai-preview-shell">
      <div className={styles.frame}>
        {screen === "scope" && (
          <section className={styles.selection} aria-labelledby="ai-preview-title">
            <header className={styles.topbar}>
              <Link className={`icon-button ${styles.iconLink}`} href="/" aria-label={t.records}><ArrowLeftIcon /></Link>
              <button className={styles.historyButton} type="button" onClick={() => setScreen("threads")}>{t.history}</button>
            </header>
            <div className={styles.brandLine}><span>BebeStat</span><i>{t.preview}</i></div>
            <h1 id="ai-preview-title">{t.title}</h1>
            <p className={styles.lead} data-testid="ai-preview-intro">{t.intro}</p>
            <div className={styles.scopeChoices}>
              <button type="button" onClick={() => chooseScope("GENERAL")}>
                <span className={styles.scopeMark}>G</span>
                <span><strong>{t.general}</strong><small>{t.generalDetail}</small></span>
                <b aria-hidden="true">→</b>
              </button>
              <button type="button" onClick={() => chooseScope("CHILD")}>
                <span className={`${styles.scopeMark} ${styles.childMark}`}>1</span>
                <span><strong>{t.child}</strong><small>{t.childDetail}</small></span>
                <b aria-hidden="true">→</b>
              </button>
            </div>
            <p className={styles.directInput}>{t.directInput}</p>
            <aside className={styles.boundaryNote}>
              <span aria-hidden="true">↯</span>
              <p>{t.onlineOnly}</p>
            </aside>
          </section>
        )}

        {screen === "consent" && (
          <section className={styles.consent} aria-labelledby="ai-consent-title">
            <header className={styles.topbar}>
              <button className={`icon-button ${styles.iconButton}`} type="button" onClick={() => setScreen("scope")} aria-label={t.back}><ArrowLeftIcon /></button>
              <span className={styles.previewTag}>{t.preview}</span>
            </header>
            <p className={styles.stepLabel}>01 / 01</p>
            <h1 id="ai-consent-title">{t.consentTitle}</h1>
            <p className={styles.lead}>{t.consentLead}</p>
            <ol className={styles.consentFacts}>
              <li><span>90</span><p>{t.consentOne}</p></li>
              <li><span>30</span><p>{t.consentTwo}</p></li>
              <li><span>1</span><p>{t.consentThree}</p></li>
            </ol>
            <label className={styles.consentCheck}>
              <input type="checkbox" checked={consentChecked} onChange={(event) => setConsentChecked(event.target.checked)} />
              <span aria-hidden="true" />
              <b>{t.consentCheck}</b>
            </label>
            <button className={styles.primaryButton} type="button" disabled={!consentChecked} onClick={acceptConsent}>{t.continue}</button>
          </section>
        )}

        {screen === "threads" && (
          <section className={styles.threads} aria-labelledby="ai-threads-title">
            <header className={styles.topbar}>
              <button className={`icon-button ${styles.iconButton}`} type="button" onClick={() => setScreen(hasThread ? "chat" : "scope")} aria-label={t.back}><ArrowLeftIcon /></button>
              <button className={styles.newButton} type="button" onClick={startNewThread}><PlusIcon />{t.newThread}</button>
            </header>
            <div className={styles.brandLine}><span>BebeStat</span><i>{t.preview}</i></div>
            <h1 id="ai-threads-title">{t.history}</h1>
            <p className={styles.threadNotice}>{t.threadNotice}</p>
            {!hasThread ? <p className={styles.empty}>{t.emptyThreads}</p> : (
              <article className={styles.threadRow}>
                <button type="button" className={styles.threadOpen} onClick={() => setScreen("chat")}>
                  <span><strong>{threadTitle}</strong><small>{archived ? t.archived : t.activeThread}</small></span>
                  <b>{t.open}</b>
                </button>
                <div className={styles.threadActions}>
                  <button type="button" onClick={() => setArchived((value) => !value)}>{archived ? t.restore : t.archive}</button>
                  <button type="button" onClick={startNewThread}>{t.delete}</button>
                </div>
              </article>
            )}
          </section>
        )}

        {screen === "chat" && (
          <section className={styles.chat} aria-labelledby="ai-chat-title">
            <header className={styles.chatHeader}>
              <button className={`icon-button ${styles.iconButton}`} type="button" onClick={() => setScreen("threads")} aria-label={t.history}><ArrowLeftIcon /></button>
              <div><span>BebeStat AI</span><h1 id="ai-chat-title">{threadTitle}</h1></div>
              <button className={`icon-button ${styles.newIconButton}`} type="button" onClick={startNewThread} aria-label={t.newThread}><PlusIcon /></button>
            </header>
            <button className={styles.scopeRibbon} type="button" onClick={startNewThread}>
              <span><i className={scope === "CHILD" ? styles.childDot : ""} />{scope === "CHILD" ? t.childMode : t.generalMode}</span>
              <small>{scope === "CHILD" ? t.recordUsed : t.noRecord}</small>
            </button>
            {!online && <div className={styles.offlineAlert} role="alert"><strong>{t.unavailable}</strong><span>{t.unavailableDetail}</span><Link href="/">{t.records}</Link></div>}
            <div className={styles.messages} aria-live="polite">
              {messages.map((message) => (
                <div key={message.id} className={message.role === "USER" ? styles.userMessage : styles.assistantMessage}>
                  {message.role === "ASSISTANT" && <span className={styles.aiMonogram}>H</span>}
                  <p data-testid="ai-message">{message.text}</p>
                </div>
              ))}
              {pending && <div className={styles.pendingMessage}><span /><span /><span /><b className="sr-only">{t.generating}</b></div>}
              {!pending && messages.length === 1 && (
                <div className={styles.quickPrompts}>
                  <button type="button" onClick={() => sendMessage(t.quickOne)}>{t.quickOne}</button>
                  {scope === "CHILD" && <button type="button" onClick={() => sendMessage(t.quickTwo)}>{t.quickTwo}</button>}
                </div>
              )}
              {messages.some((message) => message.role === "USER") && !pending && (
                <div className={styles.evidence}>
                  <button type="button" aria-expanded={evidenceOpen} onClick={() => setEvidenceOpen((value) => !value)}>{t.evidence}<ChevronIcon /></button>
                  <div className={evidenceOpen ? styles.evidenceOpen : ""}><div><strong>{t.evidenceTitle}</strong><p>{t.evidenceBody}</p></div></div>
                </div>
              )}
            </div>
            <form className={styles.composer} onSubmit={(event) => { event.preventDefault(); sendMessage(); }}>
              <label>
                <span className="sr-only">{t.placeholder}</span>
                <textarea rows={1} maxLength={1_500} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={t.placeholder} disabled={pending || archived} />
              </label>
              <span className={styles.characterCount}>{draft.length}/1500</span>
              <button type="submit" disabled={!draft.trim() || pending || !online || archived} aria-label={t.send}>↑</button>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}
