"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import type { Locale } from "@/lib/domain";
import { AI_RUNTIME_LIMITS } from "@/lib/ai-runtime";
import {
  LOCALE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  resolveInitialLocale,
  resolveTheme,
  type Theme,
  type ThemePreference,
} from "@/lib/device-preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import { ArrowLeftIcon, ChevronIcon, PhotoIcon, PlusIcon } from "./Icons";
import styles from "./AiChatPreview.module.css";

type Scope = "GENERAL" | "CHILD";
type Screen = "scope" | "consent" | "chat" | "threads";
type EvidenceClaim = { quote: string; factIds: string[] };
type Message = { id: string; role: "USER" | "ASSISTANT"; text: string; evidence?: EvidenceClaim[]; imageAttached?: boolean };
type ImageAttachment = { dataUrl: string };
type RuntimeBaby = { babyId: string; displayName: string };
type RuntimeThread = {
  threadId: string;
  familyId: string;
  scope: Scope;
  babyId: string | null;
  title: string | null;
  createdAt: string;
  archivedAt: string | null;
};
type RuntimeContext = { accessToken: string; familyId: string; babies: RuntimeBaby[] };

async function imageAttachment(file: File): Promise<ImageAttachment> {
  if ((file.type && !file.type.startsWith("image/")) || file.size > AI_RUNTIME_LIMITS.imageSourceBytes) {
    throw new Error("AI_IMAGE_INVALID");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = document.createElement("img");
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("AI_IMAGE_INVALID"));
      image.src = objectUrl;
    });
    const scale = Math.min(1, AI_RUNTIME_LIMITS.imageLongEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("AI_IMAGE_INVALID");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encode = (quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    let blob = await encode(0.82);
    if (blob && blob.size > AI_RUNTIME_LIMITS.imageBytes) blob = await encode(0.62);
    if (!blob || blob.size > AI_RUNTIME_LIMITS.imageBytes) throw new Error("AI_IMAGE_INVALID");
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("AI_IMAGE_INVALID"));
      reader.onerror = () => reject(new Error("AI_IMAGE_INVALID"));
      reader.readAsDataURL(blob);
    });
    return { dataUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function aiRequest<T>(path: string, accessToken: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const result = await response.json().catch(() => ({ code: "AI_UNAVAILABLE" })) as T & { code?: string };
  if (!response.ok) throw new Error(result.code ?? "AI_UNAVAILABLE");
  return result;
}

const copy = {
  ko: {
    preview: "내부 화면 검증",
    beta: "가족 베타",
    title: "AI에게 묻기",
    intro: "육아에 관해 묻거나, 선택한 아이의 BebeStat 기록을 참고해 질문할 수 있어요.",
    general: "일반 정보로 답변",
    generalDetail: "BebeStat 기록을 불러오지 않아요",
    child: "아이 1에게 맞춰 답변",
    childDetail: "선택한 한 아이의 최신 기록만 참고해요",
    directInput: "대화에 직접 입력한 내용과 첨부한 사진은 답변에 사용돼요.",
    onlineOnly: "AI 질문은 인터넷 연결이 필요해요. 기록 기능은 오프라인에서도 계속 사용할 수 있어요.",
    records: "기록으로 돌아가기",
    history: "내 대화",
    consentTitle: "AI 데이터 사용 안내",
    consentLead: "질문을 보내기 전에 이 계정의 동의가 필요해요.",
    consentOne: "AI 대화와 사용한 기록 묶음은 BebeStat에 90일간 보관돼요.",
    consentTwo: "외부 AI 제공자에 보낸 내용은 안전 점검 목적으로 최대 30일 남을 수 있어요.",
    consentThree: "다른 부모의 동의와 대화는 공유되지 않아요.",
    consentFour: "의료인이 검수한 진료 안내가 아니며 진단·치료 판단에 사용할 수 없어요.",
    consentPhoto: "첨부 사진은 해당 질문에만 사용하며 BebeStat에 원본을 저장하지 않아요.",
    consentCheck: "위 내용을 확인했고 AI 기능 사용에 동의해요.",
    liveConsentCheck: "질문·선택 기록·첨부 사진의 외부 AI 전송과 의료적 한계를 확인했어요.",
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
    greetingChild: "아이 1에 관해 궁금한 내용을 적어주세요. 필요한 최소 기록만 확인해요.",
    placeholder: "질문을 입력해주세요",
    send: "보내기",
    generating: "답변을 확인하고 있어요",
    mockGeneral: "화면 동작을 확인하기 위한 mock 응답이에요. 실제 AI에는 연결하지 않았고 BebeStat 기록도 사용하지 않았어요.",
    mockChild: "화면 동작을 확인하기 위한 mock 응답이에요. 실제 AI와 아이 기록에는 연결하지 않았어요.",
    evidence: "사용한 기록과 한계",
    evidenceTitle: "현재 내부 preview의 범위",
    liveEvidenceTitle: "이번 답변이 참고한 범위",
    evidenceBody: "실제 아이 기록, 자유 메모, 가족 정보는 읽거나 전송하지 않았어요. 운영 활성화 전에는 이 경계를 유지해요.",
    quickOne: "배변을 힘들어 보일 때 어떻게 도울 수 있을까?",
    liveQuickOne: "신생아 수면 환경에서 기본적으로 확인할 점은?",
    quickTwo: "오늘 수유 기록에서 확인할 점이 있을까?",
    unavailable: "지금은 AI 질문을 보낼 수 없어요.",
    unavailableDetail: "인터넷 연결 후 다시 시도해주세요. 기존 기록 저장과 조회에는 영향이 없어요.",
    emptyThreads: "아직 저장된 대화가 없어요.",
    delete: "삭제",
    rename: "수정",
    titleLabel: "대화 제목",
    save: "저장",
    cancel: "취소",
    open: "열기",
    threadNotice: "이 화면의 대화는 새로고침하면 사라지는 내부 fixture예요.",
    runtimeNotice: "이 계정에 저장된 내부 mock 대화예요. 외부 AI에는 전송하지 않아요.",
    liveRuntimeNotice: "이 계정의 대화예요. 질문, 필요한 최소 기록과 첨부 사진은 답변을 위해 OpenAI에 전송돼요.",
    loading: "AI 환경을 준비하고 있어요.",
    loginRequired: "기록 화면에서 로그인한 뒤 다시 열어주세요.",
    retry: "다시 시도",
    deleteConfirm: "이 대화와 저장된 메시지를 삭제할까요? 삭제 후 복구할 수 없어요.",
    deleteAll: "내 대화 전체 삭제",
    deleteAllHelp: "이 계정의 AI 대화만 삭제해요. 아이 기록과 다른 부모의 대화는 그대로 유지돼요.",
    deleteAllConfirm: "이 계정의 모든 AI 대화를 삭제할까요? 복구할 수 없으며 아이 기록과 다른 부모의 대화는 삭제되지 않아요.",
    runtimeEvidence: "이 답변에는 표시할 수치 근거가 없어요. 외부 AI에는 아직 전송하지 않아요.",
    liveRuntimeEvidence: "이 답변에는 표시할 BebeStat 수치 근거가 없어요.",
    medicalNotice: "의료인 미검수 가족 베타예요. 진단·치료 판단에 사용하지 마세요. 응급 상황은 119, 밤·휴일 소아상담은 #8000을 이용해주세요.",
    newTurnsOff: "새 AI 질문은 잠시 중지됐어요. 기존 대화와 기록 기능은 계속 사용할 수 있어요.",
    noBaby: "선택할 수 있는 아이가 없어요.",
    attachPhoto: "사진 첨부",
    removePhoto: "첨부 사진 삭제",
    photoReady: "사진 1장 준비됨",
    photoOneTurn: "원본은 저장하지 않고 이번 질문에만 사용해요.",
    photoWasAttached: "사진 첨부 · 원본 미보관",
    photoProcessing: "사진을 준비하고 있어요.",
    photoInvalid: "사진을 처리하지 못했어요. JPEG, PNG 또는 WEBP 사진을 다시 선택해주세요.",
  },
  ja: {
    preview: "内部画面テスト",
    beta: "家族ベータ",
    title: "AIに聞く",
    intro: "育児について聞いたり、選択した赤ちゃんのBebeStat記録を参考に質問できます。",
    general: "一般情報で回答",
    generalDetail: "BebeStatの記録は読み込みません",
    child: "赤ちゃん1に合わせて回答",
    childDetail: "選択した一人の最新記録だけを参考にします",
    directInput: "会話に直接入力した内容と添付した写真は回答に使用されます。",
    onlineOnly: "AIへの質問にはインターネット接続が必要です。記録機能はオフラインでも引き続き使えます。",
    records: "記録に戻る",
    history: "自分の会話",
    consentTitle: "AIデータ利用のご案内",
    consentLead: "質問を送る前に、このアカウントでの同意が必要です。",
    consentOne: "AI会話と参照した記録のまとまりはBebeStatに90日間保存されます。",
    consentTwo: "外部AI提供者へ送信した内容は安全確認のため最大30日残る場合があります。",
    consentThree: "もう一人の保護者の同意や会話とは共有されません。",
    consentFour: "医療従事者が確認した診療案内ではなく、診断・治療の判断には利用できません。",
    consentPhoto: "添付写真はその質問だけに使用し、BebeStatには原本を保存しません。",
    consentCheck: "上記を確認し、AI機能の利用に同意します。",
    liveConsentCheck: "質問・選択した記録・添付写真の外部AI送信と医療上の限界を確認しました。",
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
    greetingChild: "赤ちゃん1について気になることを入力してください。必要最小限の記録だけを確認します。",
    placeholder: "質問を入力してください",
    send: "送信",
    generating: "回答を確認しています",
    mockGeneral: "画面動作を確認するためのmock回答です。実際のAIには接続せず、BebeStat記録も使用していません。",
    mockChild: "画面動作を確認するためのmock回答です。実際のAIや赤ちゃんの記録には接続していません。",
    evidence: "使用した記録と限界",
    evidenceTitle: "現在の内部previewの範囲",
    liveEvidenceTitle: "今回の回答が参照した範囲",
    evidenceBody: "実際の赤ちゃんの記録、自由メモ、家族情報は読み取りも送信もしていません。本番有効化まではこの境界を維持します。",
    quickOne: "排便がつらそうなとき、どう手伝えばいい？",
    liveQuickOne: "新生児の睡眠環境で基本的に確認する点は？",
    quickTwo: "今日の授乳記録で確認する点はある？",
    unavailable: "現在AIへの質問を送れません。",
    unavailableDetail: "インターネット接続後に再度お試しください。既存の記録保存と閲覧には影響しません。",
    emptyThreads: "保存された会話はまだありません。",
    delete: "削除",
    rename: "編集",
    titleLabel: "会話のタイトル",
    save: "保存",
    cancel: "キャンセル",
    open: "開く",
    threadNotice: "この画面の会話は再読み込みすると消える内部fixtureです。",
    runtimeNotice: "このアカウントに保存された内部mock会話です。外部AIには送信しません。",
    liveRuntimeNotice: "このアカウントの会話です。質問、必要最小限の記録、添付写真は回答のためOpenAIに送信されます。",
    loading: "AI環境を準備しています。",
    loginRequired: "記録画面でログインしてから、もう一度開いてください。",
    retry: "再試行",
    deleteConfirm: "この会話と保存されたメッセージを削除しますか？削除後は元に戻せません。",
    deleteAll: "自分の会話をすべて削除",
    deleteAllHelp: "このアカウントのAI会話だけを削除します。赤ちゃんの記録ともう一人の保護者の会話は残ります。",
    deleteAllConfirm: "このアカウントのAI会話をすべて削除しますか？元に戻せません。赤ちゃんの記録ともう一人の保護者の会話は削除されません。",
    runtimeEvidence: "この回答には表示する数値根拠がありません。外部AIにはまだ送信していません。",
    liveRuntimeEvidence: "この回答には表示するBebeStatの数値根拠がありません。",
    medicalNotice: "医療従事者未確認の家族ベータです。診断・治療の判断には使わないでください。緊急時は119、夜間・休日の小児相談は#8000をご利用ください。",
    newTurnsOff: "新しいAI質問は一時停止中です。既存の会話と記録機能は引き続き利用できます。",
    noBaby: "選択できる赤ちゃんがいません。",
    attachPhoto: "写真を添付",
    removePhoto: "添付写真を削除",
    photoReady: "写真1枚を準備しました",
    photoOneTurn: "原本は保存せず、今回の質問だけに使用します。",
    photoWasAttached: "写真添付・原本は未保存",
    photoProcessing: "写真を準備しています。",
    photoInvalid: "写真を処理できませんでした。JPEG、PNG、WEBPの写真を選び直してください。",
  },
} as const;

function initialMessage(scope: Scope, locale: Locale, childName?: string): Message {
  const t = copy[locale];
  const text = scope === "GENERAL"
    ? t.greetingGeneral
    : childName
      ? locale === "ko"
        ? `${childName}에 관해 궁금한 내용을 적어주세요. 필요한 최소 기록만 확인해요.`
        : `${childName}について気になることを入力してください。必要最小限の記録だけを確認します。`
      : t.greetingChild;
  return { id: "greeting", role: "ASSISTANT", text };
}

function evidenceLabel(factId: string, locale: Locale) {
  const metric = factId.split(":").at(-1);
  const labels: Record<string, [string, string]> = {
    FEEDING_COUNT: ["수유 횟수", "授乳回数"],
    BREAST_COUNT: ["모유 수유 횟수", "母乳回数"],
    BOTTLE_COUNT: ["젖병 수유 횟수", "哺乳瓶回数"],
    BOTTLE_ML: ["젖병 섭취량", "哺乳瓶の摂取量"],
    BREASTFEEDING_SECONDS: ["모유 수유 시간", "母乳の授乳時間"],
    URINE_COUNT: ["소변 기록 횟수", "尿の記録回数"],
    STOOL_COUNT: ["대변 기록 횟수", "便の記録回数"],
    SLEEP_SECONDS: ["수면 기록 시간", "睡眠記録時間"],
    TEMPERATURE_RANGE: ["체온 기록", "体温記録"],
    LATEST_WEIGHT: ["최근 체중 기록", "最新の体重記録"],
  };
  if (factId.startsWith("event:")) return locale === "ko" ? "개별 기록" : "個別記録";
  return labels[metric ?? ""]?.[locale === "ko" ? 0 : 1] ?? (locale === "ko" ? "BebeStat 기록" : "BebeStat記録");
}

export function AiChatPreview({ connectApi = false, liveBeta = false, newTurnsEnabled = true }: { connectApi?: boolean; liveBeta?: boolean; newTurnsEnabled?: boolean }) {
  const [locale, setLocale] = useState<Locale>("ko");
  const [theme, setTheme] = useState<Theme>("light");
  const [screen, setScreen] = useState<Screen>("scope");
  const [scope, setScope] = useState<Scope>("GENERAL");
  const [consented, setConsented] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<ImageAttachment | null>(null);
  const [imagePending, setImagePending] = useState(false);
  const [imageError, setImageError] = useState("");
  const [pending, setPending] = useState(false);
  const [online, setOnline] = useState(true);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [runtimeStatus, setRuntimeStatus] = useState<"loading" | "ready" | "error">(connectApi ? "loading" : "ready");
  const [runtimeError, setRuntimeError] = useState("");
  const [runtimeContext, setRuntimeContext] = useState<RuntimeContext | null>(null);
  const [threads, setThreads] = useState<RuntimeThread[]>([]);
  const [currentThreadId, setCurrentThreadId] = useState<string | null>(null);
  const [selectedBabyId, setSelectedBabyId] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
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

  useEffect(() => {
    if (!connectApi) return;
    const client = getSupabaseClient();
    let cancelled = false;

    async function initializeRuntime() {
      if (!client) throw new Error("AI_UNAVAILABLE");
      const { data: auth, error: authError } = await client.auth.getSession();
      if (authError || !auth.session) throw new Error("AI_AUTH_REQUIRED");

      const { data: membership, error: membershipError } = await client
        .from("family_members")
        .select("family_id")
        .eq("user_id", auth.session.user.id)
        .order("joined_at")
        .limit(1)
        .maybeSingle();
      if (membershipError || !membership) throw new Error("AI_ACCESS_DENIED");

      const familyId = String(membership.family_id);
      const { data: babyRows, error: babyError } = await client
        .from("babies")
        .select("id, display_name")
        .eq("family_id", familyId)
        .is("archived_at", null)
        .order("created_at");
      if (babyError) throw new Error("AI_UNAVAILABLE");

      const accessToken = auth.session.access_token;
      const [consentResult, threadResult] = await Promise.all([
        aiRequest<{ consent: { active: boolean } | null }>("/api/ai/consent", accessToken),
        aiRequest<{ threads: RuntimeThread[] }>("/api/ai/threads", accessToken),
      ]);
      if (cancelled) return;

      setRuntimeContext({
        accessToken,
        familyId,
        babies: (babyRows ?? []).map((baby) => ({
          babyId: String(baby.id),
          displayName: String(baby.display_name),
        })),
      });
      setConsented(Boolean(consentResult.consent?.active));
      setThreads(threadResult.threads);
      setRuntimeStatus("ready");
    }

    void initializeRuntime().catch((error: unknown) => {
      if (cancelled) return;
      setRuntimeError(error instanceof Error ? error.message : "AI_UNAVAILABLE");
      setRuntimeStatus("error");
    });
    return () => { cancelled = true; };
  }, [connectApi]);

  const t = copy[locale];
  const selectedBaby = runtimeContext?.babies.find((baby) => baby.babyId === selectedBabyId) ?? null;
  const childName = selectedBaby?.displayName ?? (locale === "ko" ? "아이 1" : "赤ちゃん1");
  const defaultThreadTitle = scope === "CHILD"
    ? locale === "ko" ? `${childName} 기록 질문` : `${childName}の記録について`
    : t.threadTitleGeneral;
  const threadTitle = threads.find((thread) => thread.threadId === currentThreadId)?.title ?? defaultThreadTitle;
  const hasThread = connectApi ? threads.length > 0 : messages.length > 0;

  function cancelPendingResponse() {
    if (responseTimer.current !== null) window.clearTimeout(responseTimer.current);
    responseTimer.current = null;
    setPending(false);
  }

  function titleForThread(thread: RuntimeThread) {
    if (thread.title) return thread.title;
    if (thread.scope === "GENERAL") return t.threadTitleGeneral;
    const name = runtimeContext?.babies.find((baby) => baby.babyId === thread.babyId)?.displayName ?? childName;
    return locale === "ko" ? `${name} 기록 질문` : `${name}の記録について`;
  }

  async function createRuntimeThread(nextScope: Scope, babyId: string | null) {
    if (!runtimeContext) throw new Error("AI_UNAVAILABLE");
    const result = await aiRequest<{
      thread: Omit<RuntimeThread, "familyId" | "archivedAt" | "title">;
    }>("/api/ai/threads", runtimeContext.accessToken, {
      method: "POST",
      body: JSON.stringify({ familyId: runtimeContext.familyId, scope: nextScope, babyId }),
    });
    const thread: RuntimeThread = {
      ...result.thread,
      familyId: runtimeContext.familyId,
      title: null,
      archivedAt: null,
    };
    setThreads((current) => [thread, ...current]);
    setCurrentThreadId(thread.threadId);
    setScope(thread.scope);
    setSelectedBabyId(thread.babyId);
    const name = runtimeContext.babies.find((baby) => baby.babyId === thread.babyId)?.displayName;
    setMessages([initialMessage(thread.scope, locale, name)]);
    setScreen("chat");
  }

  async function chooseScope(nextScope: Scope, babyId: string | null = null) {
    cancelPendingResponse();
    setScope(nextScope);
    setSelectedBabyId(babyId);
    setEvidenceOpen(false);
    setRuntimeError("");
    if (!connectApi) {
      if (!consented) {
        setScreen("consent");
        return;
      }
      setMessages([initialMessage(nextScope, locale)]);
      setScreen("chat");
      return;
    }
    if (!newTurnsEnabled) {
      setRuntimeError("AI_NEW_TURNS_DISABLED");
      return;
    }
    if (!consented) {
      setScreen("consent");
      return;
    }
    setActionPending(true);
    try {
      await createRuntimeThread(nextScope, babyId);
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : "AI_UNAVAILABLE");
    } finally {
      setActionPending(false);
    }
  }

  async function acceptConsent() {
    if (!consentChecked || actionPending) return;
    if (!connectApi) {
      setConsented(true);
      setMessages([initialMessage(scope, locale)]);
      setScreen("chat");
      return;
    }
    if (!runtimeContext) return;
    setActionPending(true);
    setRuntimeError("");
    try {
      await aiRequest("/api/ai/consent", runtimeContext.accessToken, {
        method: "POST",
        body: JSON.stringify({ locale: locale === "ko" ? "ko-KR" : "ja-JP" }),
      });
      setConsented(true);
      await createRuntimeThread(scope, selectedBabyId);
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : "AI_UNAVAILABLE");
    } finally {
      setActionPending(false);
    }
  }

  function startNewThread() {
    if (connectApi && !newTurnsEnabled) {
      setRuntimeError("AI_NEW_TURNS_DISABLED");
      return;
    }
    cancelPendingResponse();
    setDraft("");
    setAttachment(null);
    setImageError("");
    setMessages([]);
    setCurrentThreadId(null);
    setSelectedBabyId(null);
    setRuntimeError("");
    setScreen("scope");
  }

  async function openRuntimeThread(thread: RuntimeThread) {
    if (!runtimeContext || actionPending) return;
    setActionPending(true);
    setRuntimeError("");
    try {
      if (thread.archivedAt) {
        await aiRequest(
          `/api/ai/threads/${thread.threadId}`,
          runtimeContext.accessToken,
          { method: "PATCH", body: JSON.stringify({ archived: false }) },
        );
        setThreads((current) => current.map((item) => item.threadId === thread.threadId
          ? { ...item, archivedAt: null }
          : item));
      }
      const result = await aiRequest<{
        thread: RuntimeThread & {
          messages: Array<{ messageId: string; role: "USER" | "ASSISTANT"; content: string; evidence?: EvidenceClaim[] }>;
        };
      }>(`/api/ai/threads/${thread.threadId}`, runtimeContext.accessToken);
      setCurrentThreadId(thread.threadId);
      setScope(thread.scope);
      setSelectedBabyId(thread.babyId);
      setMessages([
        initialMessage(
          thread.scope,
          locale,
          runtimeContext.babies.find((baby) => baby.babyId === thread.babyId)?.displayName,
        ),
        ...result.thread.messages.map((message) => ({
          id: message.messageId,
          role: message.role,
          text: message.content,
          evidence: message.evidence,
        })),
      ]);
      setScreen("chat");
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : "AI_UNAVAILABLE");
    } finally {
      setActionPending(false);
    }
  }

  async function deleteRuntimeThread(thread: RuntimeThread) {
    if (!runtimeContext || actionPending || !window.confirm(t.deleteConfirm)) return;
    setActionPending(true);
    setRuntimeError("");
    try {
      await aiRequest(`/api/ai/threads/${thread.threadId}`, runtimeContext.accessToken, {
        method: "DELETE",
        body: JSON.stringify({}),
      });
      setThreads((current) => current.filter((item) => item.threadId !== thread.threadId));
      if (thread.threadId === currentThreadId) startNewThread();
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : "AI_UNAVAILABLE");
    } finally {
      setActionPending(false);
    }
  }

  async function deleteAllRuntimeThreads() {
    if (!hasThread || actionPending || !window.confirm(t.deleteAllConfirm)) return;
    setActionPending(true);
    setRuntimeError("");
    try {
      if (connectApi) {
        if (!runtimeContext) return;
        await aiRequest("/api/ai/data", runtimeContext.accessToken, {
          method: "DELETE",
          body: JSON.stringify({}),
        });
      }
      cancelPendingResponse();
      setThreads([]);
      setMessages([]);
      setCurrentThreadId(null);
      setSelectedBabyId(null);
      setEditingThreadId(null);
      setScreen("threads");
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : "AI_UNAVAILABLE");
    } finally {
      setActionPending(false);
    }
  }

  async function renameRuntimeThread(thread: RuntimeThread) {
    const title = titleDraft.trim();
    if (!runtimeContext || actionPending || !title || title.length > 40) return;
    setActionPending(true);
    setRuntimeError("");
    try {
      const result = await aiRequest<{ title: string }>(
        `/api/ai/threads/${thread.threadId}`,
        runtimeContext.accessToken,
        { method: "PATCH", body: JSON.stringify({ title }) },
      );
      setThreads((current) => current.map((item) => item.threadId === thread.threadId
        ? { ...item, title: result.title }
        : item));
      setEditingThreadId(null);
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : "AI_UNAVAILABLE");
    } finally {
      setActionPending(false);
    }
  }

  async function selectImage(file: File | undefined) {
    if (!file || pending || imagePending) return;
    setImagePending(true);
    setImageError("");
    try {
      setAttachment(await imageAttachment(file));
    } catch {
      setAttachment(null);
      setImageError(t.photoInvalid);
    } finally {
      setImagePending(false);
    }
  }

  async function sendMessage(value = draft) {
    const text = value.trim();
    if (!text || text.length > 1_500 || pending || imagePending || !online || (connectApi && !newTurnsEnabled)) return;
    const image = attachment;
    const messageId = connectApi ? crypto.randomUUID() : String(sequence.current++);
    setMessages((current) => [...current, { id: messageId, role: "USER", text, imageAttached: Boolean(image) }]);
    setDraft("");
    setAttachment(null);
    setImageError("");
    setPending(true);
    setRuntimeError("");
    if (connectApi) {
      if (!runtimeContext || !currentThreadId) {
        setPending(false);
        setRuntimeError("AI_STATE_INVALID");
        return;
      }
      try {
        const result = await aiRequest<{ turnId: string; status: string }>(
          "/api/ai/turns",
          runtimeContext.accessToken,
          {
            method: "POST",
            body: JSON.stringify({
              threadId: currentThreadId,
              clientTurnId: crypto.randomUUID(),
              text,
              locale: locale === "ko" ? "ko-KR" : "ja-JP",
              ...(image ? { image: { dataUrl: image.dataUrl } } : {}),
            }),
          },
        );
        if (result.status !== "COMPLETED") throw new Error("AI_STATE_INVALID");
        const turn = await aiRequest<{
          turn: { assistant: { content: string; evidence: EvidenceClaim[] } | null };
        }>(`/api/ai/turns/${result.turnId}`, runtimeContext.accessToken);
        if (!turn.turn.assistant) throw new Error("AI_STATE_INVALID");
        const assistant = turn.turn.assistant;
        setMessages((current) => [...current, {
          id: result.turnId,
          role: "ASSISTANT",
          text: assistant.content,
          evidence: assistant.evidence,
        }]);
      } catch (error) {
        setRuntimeError(error instanceof Error ? error.message : "AI_UNAVAILABLE");
      } finally {
        setPending(false);
      }
      return;
    }
    responseTimer.current = window.setTimeout(() => {
      setMessages((current) => [...current, {
        id: String(sequence.current++),
        role: "ASSISTANT",
        text: scope === "CHILD" ? copy[locale].mockChild : copy[locale].mockGeneral,
      }]);
      setPending(false);
      responseTimer.current = null;
    }, 650);
  }

  if (connectApi && runtimeStatus !== "ready") {
    return (
      <main className={`prototype-root ${styles.shell}`} data-theme={theme} data-testid="ai-preview-shell">
        <div className={styles.frame}>
          <section className={styles.selection} aria-labelledby="ai-preview-title">
            <header className={styles.topbar}>
              <Link className={`icon-button ${styles.iconLink}`} href="/" aria-label={t.records}><ArrowLeftIcon /></Link>
            </header>
            <div className={styles.brandLine}><span>BebeStat</span><i>{liveBeta ? t.beta : t.preview}</i></div>
            <h1 id="ai-preview-title">{t.title}</h1>
            <p className={styles.lead}>{runtimeStatus === "loading" ? t.loading : runtimeError === "AI_AUTH_REQUIRED" ? t.loginRequired : t.unavailable}</p>
            {runtimeStatus === "error" && (
              <button className={styles.primaryButton} type="button" onClick={() => window.location.reload()}>{t.retry}</button>
            )}
          </section>
        </div>
      </main>
    );
  }

  const evidenceClaims = messages.flatMap((message) => message.evidence ?? []);

  return (
    <main className={`prototype-root ${styles.shell}`} data-theme={theme} data-testid="ai-preview-shell">
      <div className={styles.frame}>
        {screen === "scope" && (
          <section className={styles.selection} aria-labelledby="ai-preview-title">
            <header className={styles.topbar}>
              <Link className={`icon-button ${styles.iconLink}`} href="/" aria-label={t.records}><ArrowLeftIcon /></Link>
              <button className={styles.historyButton} type="button" onClick={() => setScreen("threads")}>{t.history}</button>
            </header>
            <div className={styles.brandLine}><span>BebeStat</span><i>{liveBeta ? t.beta : t.preview}</i></div>
            <h1 id="ai-preview-title">{t.title}</h1>
            <p className={styles.lead} data-testid="ai-preview-intro">{t.intro}</p>
            {liveBeta && <p className={styles.safetyNotice}>{t.medicalNotice}</p>}
            {connectApi && !newTurnsEnabled && <p className={styles.safetyNotice}>{t.newTurnsOff}</p>}
            <div className={styles.scopeChoices}>
              <button type="button" disabled={actionPending} onClick={() => void chooseScope("GENERAL")}>
                <span className={styles.scopeMark}>G</span>
                <span><strong>{t.general}</strong><small>{t.generalDetail}</small></span>
                <b aria-hidden="true">→</b>
              </button>
              {connectApi ? runtimeContext?.babies.map((baby, index) => (
                <button key={baby.babyId} type="button" disabled={actionPending} onClick={() => void chooseScope("CHILD", baby.babyId)}>
                  <span className={`${styles.scopeMark} ${styles.childMark}`}>{index + 1}</span>
                  <span><strong>{locale === "ko" ? `${baby.displayName}에게 맞춰 답변` : `${baby.displayName}に合わせて回答`}</strong><small>{t.childDetail}</small></span>
                  <b aria-hidden="true">→</b>
                </button>
              )) : (
                <button type="button" onClick={() => void chooseScope("CHILD")}>
                  <span className={`${styles.scopeMark} ${styles.childMark}`}>1</span>
                  <span><strong>{t.child}</strong><small>{t.childDetail}</small></span>
                  <b aria-hidden="true">→</b>
                </button>
              )}
            </div>
            {connectApi && runtimeContext?.babies.length === 0 && <p className={styles.empty}>{t.noBaby}</p>}
            {runtimeError && <p className={styles.empty} role="alert">{t.unavailable}</p>}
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
              <span className={styles.previewTag}>{liveBeta ? t.beta : t.preview}</span>
            </header>
            <p className={styles.stepLabel}>01 / 01</p>
            <h1 id="ai-consent-title">{t.consentTitle}</h1>
            <p className={styles.lead}>{t.consentLead}</p>
            <ol className={styles.consentFacts}>
              <li><span>90</span><p>{t.consentOne}</p></li>
              <li><span>30</span><p>{t.consentTwo}</p></li>
              <li><span>1</span><p>{t.consentThree}</p></li>
              <li><span><PhotoIcon /></span><p>{t.consentPhoto}</p></li>
              {liveBeta && <li><span>!</span><p>{t.consentFour}</p></li>}
            </ol>
            <label className={styles.consentCheck}>
              <input type="checkbox" checked={consentChecked} onChange={(event) => setConsentChecked(event.target.checked)} />
              <span aria-hidden="true" />
              <b>{liveBeta ? t.liveConsentCheck : t.consentCheck}</b>
            </label>
            {runtimeError && <p className={styles.empty} role="alert">{t.unavailable}</p>}
            <button className={styles.primaryButton} type="button" disabled={!consentChecked || actionPending} onClick={() => void acceptConsent()}>{t.continue}</button>
          </section>
        )}

        {screen === "threads" && (
          <section className={styles.threads} aria-labelledby="ai-threads-title">
            <header className={styles.topbar}>
              <button className={`icon-button ${styles.iconButton}`} type="button" onClick={() => setScreen(currentThreadId ? "chat" : "scope")} aria-label={t.back}><ArrowLeftIcon /></button>
              <button className={styles.newButton} type="button" disabled={actionPending || !newTurnsEnabled} onClick={startNewThread}><PlusIcon />{t.newThread}</button>
            </header>
            <div className={styles.brandLine}><span>BebeStat</span><i>{liveBeta ? t.beta : t.preview}</i></div>
            <h1 id="ai-threads-title">{t.history}</h1>
            <p className={styles.threadNotice}>{connectApi ? liveBeta ? t.liveRuntimeNotice : t.runtimeNotice : t.threadNotice}</p>
            {runtimeError && <p className={styles.empty} role="alert">{t.unavailable}</p>}
            {!hasThread ? <p className={styles.empty}>{t.emptyThreads}</p> : (
              connectApi ? threads.map((thread) => (
                <article className={styles.threadRow} key={thread.threadId}>
                  {editingThreadId === thread.threadId ? (
                    <form className={styles.titleEditor} onSubmit={(event) => { event.preventDefault(); void renameRuntimeThread(thread); }}>
                      <label><span className="sr-only">{t.titleLabel}</span><input autoFocus maxLength={40} value={titleDraft} onChange={(event) => setTitleDraft(event.target.value)} /></label>
                      <div>
                        <button type="button" disabled={actionPending} onClick={() => setEditingThreadId(null)}>{t.cancel}</button>
                        <button type="submit" disabled={actionPending || !titleDraft.trim()}>{t.save}</button>
                      </div>
                    </form>
                  ) : (
                    <div className={styles.threadSummary}>
                      <button type="button" className={styles.threadMeta} disabled={actionPending} aria-label={`${titleForThread(thread)} ${t.open}`} onClick={() => void openRuntimeThread(thread)}><strong>{titleForThread(thread)}</strong><small>{new Date(thread.createdAt).toLocaleString(locale === "ko" ? "ko-KR" : "ja-JP", { dateStyle: "medium", timeStyle: "short" })}</small></button>
                      <div className={styles.threadActions}>
                        <button type="button" disabled={actionPending} onClick={() => { setEditingThreadId(thread.threadId); setTitleDraft(titleForThread(thread)); }}>{t.rename}</button>
                        <button type="button" disabled={actionPending} onClick={() => void deleteRuntimeThread(thread)}>{t.delete}</button>
                      </div>
                    </div>
                  )}
                </article>
              )) : (
                <article className={styles.threadRow}>
                  <div className={styles.threadSummary}>
                    <button type="button" className={styles.threadMeta} aria-label={`${threadTitle} ${t.open}`} onClick={() => setScreen("chat")}><strong>{threadTitle}</strong></button>
                    <div className={styles.threadActions}>
                      <button type="button" onClick={startNewThread}>{t.delete}</button>
                    </div>
                  </div>
                </article>
              )
            )}
            {hasThread && (
              <aside className={styles.deleteAllPanel}>
                <p>{t.deleteAllHelp}</p>
                <button type="button" disabled={actionPending} onClick={() => void deleteAllRuntimeThreads()}>{t.deleteAll}</button>
              </aside>
            )}
          </section>
        )}

        {screen === "chat" && (
          <section className={styles.chat} aria-labelledby="ai-chat-title">
            <header className={styles.chatHeader}>
              <button className={`icon-button ${styles.iconButton}`} type="button" onClick={() => setScreen("threads")} aria-label={t.history}><ArrowLeftIcon /></button>
              <div><span>BebeStat AI</span><h1 id="ai-chat-title">{threadTitle}</h1></div>
              <button className={`icon-button ${styles.newIconButton}`} type="button" disabled={!newTurnsEnabled} onClick={startNewThread} aria-label={t.newThread}><PlusIcon /></button>
            </header>
            <button className={styles.scopeRibbon} type="button" onClick={startNewThread}>
              <span><i className={scope === "CHILD" ? styles.childDot : ""} />{scope === "CHILD" ? locale === "ko" ? `${childName}에게 맞춰 답변 중` : `${childName}に合わせて回答中` : t.generalMode}</span>
              <small>{scope === "CHILD" ? t.recordUsed : t.noRecord}</small>
            </button>
            <div className={styles.chatAlerts}>
              {liveBeta && <p className={styles.safetyNotice}>{t.medicalNotice}</p>}
              {connectApi && !newTurnsEnabled && <p className={styles.safetyNotice}>{t.newTurnsOff}</p>}
              {!online && <div className={styles.offlineAlert} role="alert"><strong>{t.unavailable}</strong><span>{t.unavailableDetail}</span><Link href="/">{t.records}</Link></div>}
              {runtimeError && <div className={styles.offlineAlert} role="alert"><strong>{t.unavailable}</strong><span>{t.unavailableDetail}</span></div>}
            </div>
            <div className={styles.messages} aria-live="polite">
              {messages.map((message) => (
                <div key={message.id} className={message.role === "USER" ? styles.userMessage : styles.assistantMessage}>
                  {message.role === "ASSISTANT" && <span className={styles.aiMonogram}>H</span>}
                  <p data-testid="ai-message">{message.imageAttached && <span className={styles.photoMarker}><PhotoIcon />{t.photoWasAttached}</span>}{message.text}</p>
                </div>
              ))}
              {pending && <div className={styles.pendingMessage}><span /><span /><span /><b className="sr-only">{t.generating}</b></div>}
              {!pending && messages.length === 1 && (
                <div className={styles.quickPrompts}>
                  <button type="button" disabled={connectApi && !newTurnsEnabled} onClick={() => void sendMessage(liveBeta ? t.liveQuickOne : t.quickOne)}>{liveBeta ? t.liveQuickOne : t.quickOne}</button>
                  {scope === "CHILD" && <button type="button" onClick={() => void sendMessage(t.quickTwo)}>{t.quickTwo}</button>}
                </div>
              )}
              {messages.some((message) => message.role === "USER") && !pending && (
                <div className={styles.evidence}>
                  <button type="button" aria-expanded={evidenceOpen} onClick={() => setEvidenceOpen((value) => !value)}>{t.evidence}<ChevronIcon /></button>
                  <div className={evidenceOpen ? styles.evidenceOpen : ""}><div><strong>{liveBeta ? t.liveEvidenceTitle : t.evidenceTitle}</strong>{evidenceClaims.length > 0 ? (
                    <ul>{evidenceClaims.map((claim, index) => <li key={`${claim.quote}-${index}`}><span>{claim.quote}</span><small>{[...new Set(claim.factIds.map((factId) => evidenceLabel(factId, locale)))].join(" · ")}</small></li>)}</ul>
                  ) : <p>{connectApi ? liveBeta ? t.liveRuntimeEvidence : t.runtimeEvidence : t.evidenceBody}</p>}</div></div>
                </div>
              )}
            </div>
            <form className={styles.composer} onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
              {attachment && <div className={styles.attachmentPreview}>
                <Image src={attachment.dataUrl} alt="" width={48} height={48} unoptimized />
                <span><strong>{t.photoReady}</strong><small>{t.photoOneTurn}</small></span>
                <button type="button" onClick={() => setAttachment(null)} aria-label={t.removePhoto}>×</button>
              </div>}
              {(imagePending || imageError) && <p className={styles.imageStatus} role={imageError ? "alert" : "status"}>{imageError || t.photoProcessing}</p>}
              <label className={styles.attachButton} aria-label={t.attachPhoto}>
                <PhotoIcon />
                <input type="file" accept="image/*" disabled={pending || imagePending || (connectApi && !newTurnsEnabled)} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void selectImage(file); }} />
              </label>
              <label>
                <span className="sr-only">{t.placeholder}</span>
                <textarea rows={1} maxLength={1_500} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={t.placeholder} disabled={pending || (connectApi && !newTurnsEnabled)} />
              </label>
              <span className={styles.characterCount}>{draft.length}/1500</span>
              <button type="submit" disabled={!draft.trim() || pending || imagePending || !online || (connectApi && !newTurnsEnabled)} aria-label={t.send}>↑</button>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}
