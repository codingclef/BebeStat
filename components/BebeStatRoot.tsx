"use client";

import Image from "next/image";
import appIcon from "@/public/bebestat-icon-192.png";
import { useCallback, useEffect, useState } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { CareRepository } from "@/lib/care-repository";
import { clearAllFamilyChildPhotoCache, clearOtherActorsFamilyChildPhotoCache } from "@/lib/child-photo-cache";
import { documentLanguage, LOCALE_STORAGE_KEY, resolveInitialLocale, saveLocale } from "@/lib/device-preferences";
import type { FamilyRecorder, FamilyRole, Locale } from "@/lib/domain";
import { clearCachedFamilyIdentity, readCachedFamilyIdentity, writeCachedFamilyIdentity } from "@/lib/family-identity-cache";
import { clearRetiredDeviceRecords, getBebeStatDatabase } from "@/lib/device-database";
import { clearRetiredAuthSession, getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase-client";
import { disableFeedingNotifications } from "@/lib/feeding-notifications-client";
import { clearOutfitFeedback } from "@/lib/outfit-feedback";
import { BebeStatApp } from "./BebeStatApp";

type FamilyIdentity = { familyId: string; role: FamilyRole; members: FamilyRecorder[] };
type OfflineActor = { userId: string; email: string };
type InviteResponse = { code: string; expiresAt: string; invitedEmail: string };

function AuthScreen({ client, locale, onLocale }: { client: SupabaseClient; locale: Locale; onLocale: (locale: Locale) => void }) {
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [step, setStep] = useState<"email" | "otp">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function sendOtp() {
    if (!client || !email.trim()) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const result = await response.json().catch(() => ({ code: "OTP_SEND_FAILED" })) as { code?: string };
      if (!response.ok) {
        const messages: Record<string, { ko: string; ja: string }> = {
          INVALID_EMAIL: { ko: "이메일 주소를 확인해주세요.", ja: "メールアドレスをご確認ください。" },
          BETA_NOT_INVITED: { ko: "아직 초대되지 않은 이메일이에요.", ja: "まだ招待されていないメールアドレスです。" },
          OTP_RATE_LIMIT: { ko: "잠시 후 인증번호를 다시 요청해주세요.", ja: "しばらくしてから認証番号を再度リクエストしてください。" },
        };
        setError(messages[result.code ?? ""]?.[locale] ?? (locale === "ko" ? "인증번호를 보내지 못했어요. 잠시 후 다시 시도해주세요." : "認証番号を送信できませんでした。しばらくしてからもう一度お試しください。"));
        return;
      }
      setStep("otp");
    } catch {
      setError(locale === "ko" ? "네트워크 연결을 확인해주세요." : "ネットワーク接続をご確認ください。");
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    if (!client || token.length !== 6) return;
    setBusy(true);
    setError("");
    const { error: authError } = await client.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: "email" });
    setBusy(false);
    if (authError) setError(locale === "ko" ? "인증번호가 맞지 않거나 만료됐어요." : "認証番号が正しくないか、有効期限が切れています。");
  }

  return (
    <main className="auth-screen">
      <div className="auth-language" aria-label={locale === "ko" ? "언어 선택" : "言語選択"}>
        <button className={locale === "ko" ? "active" : ""} onClick={() => onLocale("ko")}>한국어</button>
        <button className={locale === "ja" ? "active" : ""} onClick={() => onLocale("ja")}>日本語</button>
      </div>
      <section className="auth-panel" aria-labelledby="auth-title">
        <Image src={appIcon} unoptimized width="68" height="68" alt="" preload />
        <p className="auth-brand">BebeStat</p>
        <h1 id="auth-title">{step === "email" ? (locale === "ko" ? "가족의 기록을 안전하게" : "家族の記録を安全に") : (locale === "ko" ? "메일을 확인해주세요" : "メールをご確認ください")}</h1>
        <p className="auth-description">
          {step === "email"
            ? (locale === "ko" ? "이메일로 받은 6자리 인증번호만 입력하면 돼요. 로그인 상태는 이 기기에 유지됩니다." : "メールで届く6桁の認証番号を入力してください。ログイン状態はこの端末に保持されます。")
            : (locale === "ko" ? `${email}로 보낸 6자리 번호를 입력해주세요.` : `${email}に送信した6桁の番号を入力してください。`)}
        </p>
        {step === "email" ? (
          <label className="auth-field"><span>{locale === "ko" ? "이메일" : "メール"}</span><input type="email" inputMode="email" autoComplete="email" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" onKeyDown={(event) => { if (event.key === "Enter") void sendOtp(); }} /></label>
        ) : (
          <label className="auth-field"><span>{locale === "ko" ? "인증번호" : "認証番号"}</span><input className="otp-input" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={token} onChange={(event) => setToken(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" onKeyDown={(event) => { if (event.key === "Enter") void verifyOtp(); }} /></label>
        )}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-submit" disabled={busy || (step === "email" ? !email.includes("@") : token.length !== 6)} onClick={() => void (step === "email" ? sendOtp() : verifyOtp())}>
          {busy ? (locale === "ko" ? "잠시만요" : "少々お待ちください") : step === "email" ? (locale === "ko" ? "인증번호 받기" : "認証番号を受け取る") : (locale === "ko" ? "로그인하기" : "ログイン")}
        </button>
        {step === "otp" && <div className="auth-secondary"><button onClick={() => { setStep("email"); setToken(""); setError(""); }}>{locale === "ko" ? "이메일 변경" : "メールを変更"}</button><button disabled={busy} onClick={() => void sendOtp()}>{locale === "ko" ? "번호 다시 받기" : "再送信"}</button></div>}
      </section>
      <div className="auth-footnote">
        <p>{locale === "ko" ? "현재는 초대한 가족만 사용하는 비공개 베타예요." : "現在は招待された家族向けの非公開ベータです。"}</p>
        <div className="auth-footnote-links">
          <a href="/about">{locale === "ko" ? "BebeStat 소개 보기" : "BebeStatについて"}</a>
          <span aria-hidden="true">·</span>
          <a href="/rescue">{locale === "ko" ? "이 기기 기록 백업" : "この端末の記録をバックアップ"}</a>
        </div>
      </div>
    </main>
  );
}

function InviteAcceptScreen({ locale, email, busy, error, onAccept, onSignOut }: { locale: Locale; email: string; busy: boolean; error: string; onAccept: (code: string) => Promise<void>; onSignOut: () => Promise<void> }) {
  const [code, setCode] = useState("");
  return (
    <main className="auth-screen">
      <section className="auth-panel" aria-labelledby="invite-title">
        <Image src={appIcon} unoptimized width="68" height="68" alt="" preload />
        <p className="auth-brand">BebeStat</p>
        <h1 id="invite-title">{locale === "ko" ? "가족 초대코드를 입력해주세요" : "家族の招待コードを入力してください"}</h1>
        <p className="auth-description">{locale === "ko" ? `${email}로 초대받은 8자리 코드를 입력하면 같은 가족 기록에 연결돼요.` : `${email}宛ての8桁のコードを入力すると、同じ家族の記録に接続されます。`}</p>
        <label className="auth-field"><span>{locale === "ko" ? "초대코드" : "招待コード"}</span><input className="invite-code-input" inputMode="text" autoCapitalize="characters" autoComplete="off" autoFocus maxLength={9} value={code} onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 9))} placeholder="ABCD-2345" onKeyDown={(event) => { if (event.key === "Enter" && code.replace(/-/g, "").length === 8) void onAccept(code); }} /></label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-submit" disabled={busy || code.replace(/-/g, "").length !== 8} onClick={() => void onAccept(code)}>{busy ? (locale === "ko" ? "연결 중이에요" : "接続中です") : (locale === "ko" ? "가족에 참여하기" : "家族に参加する")}</button>
        <div className="auth-secondary"><button onClick={() => void onSignOut()}>{locale === "ko" ? "다른 이메일로 로그인" : "別のメールでログイン"}</button></div>
      </section>
      <div className="auth-footnote"><p>{locale === "ko" ? "코드는 생성 후 1시간 동안 한 번만 사용할 수 있어요." : "コードは発行後1時間以内に一度だけ使用できます。"}</p><a href="/rescue">{locale === "ko" ? "이 기기 기록 백업" : "この端末の記録をバックアップ"}</a></div>
    </main>
  );
}

export function BebeStatRoot({ appVersion }: { appVersion: string }) {
  const configured = isSupabaseConfigured();
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [locale, setLocale] = useState<Locale>("ko");
  const [session, setSession] = useState<Session | null>(null);
  const [offlineActor, setOfflineActor] = useState<OfflineActor | null>(null);
  const [family, setFamily] = useState<FamilyIdentity | null>(null);
  const [needsInvite, setNeedsInvite] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [ready, setReady] = useState(!configured);
  const [error, setError] = useState("");

  const restoreCachedIdentity = useCallback((expectedUserId?: string) => {
    const cached = readCachedFamilyIdentity(window.localStorage);
    if (!cached || (expectedUserId && cached.userId !== expectedUserId)) return false;
    setFamily({ familyId: cached.familyId, role: cached.role, members: cached.members });
    setOfflineActor({ userId: cached.userId, email: cached.email });
    setNeedsInvite(false);
    setError("");
    setReady(true);
    return true;
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setLocale(resolveInitialLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY), navigator.languages));
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    document.documentElement.lang = documentLanguage(locale);
  }, [locale]);

  useEffect(() => {
    let cancelled = false;
    void getSupabaseClient()?.then((next) => {
      if (!cancelled) setClient(next);
    }).catch((cause: unknown) => {
      if (cancelled) return;
      setError(cause instanceof Error ? cause.message : "가족 기록을 불러오지 못했어요");
      setReady(true);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    void client.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      if (data.session) {
        setOfflineActor(null);
      } else if (!navigator.onLine && restoreCachedIdentity()) {
        return;
      } else {
        setReady(true);
      }
    }).catch(() => {
      if (!cancelled && (!navigator.onLine && restoreCachedIdentity())) return;
      if (!cancelled) setReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => {
      if (cancelled) return;
      if (event === "SIGNED_OUT") {
        void getBebeStatDatabase().then((db) => clearAllFamilyChildPhotoCache(db)).catch(() => undefined);
      } else if (nextSession?.user?.id) {
        void getBebeStatDatabase().then((db) => clearOtherActorsFamilyChildPhotoCache(db, nextSession.user.id)).catch(() => undefined);
      }
      setSession(nextSession);
      if (nextSession) {
        setOfflineActor(null);
        setFamily(null);
        setNeedsInvite(false);
        setReady(false);
      } else if (!navigator.onLine && restoreCachedIdentity()) {
        return;
      } else {
        setOfflineActor(null);
        setFamily(null);
        setNeedsInvite(false);
        setReady(true);
      }
    });
    return () => { cancelled = true; listener.subscription.unsubscribe(); };
  }, [client, restoreCachedIdentity]);

  useEffect(() => {
    if (!client || !session) return;
    const activeSession = session;
    let cancelled = false;
    async function prepareFamily() {
      setReady(false);
      setError("");
      setNeedsInvite(false);
      const { data: membership, error: memberError } = await client!.from("family_members").select("family_id, role").eq("user_id", activeSession.user.id).order("joined_at").limit(1).maybeSingle();
      if (memberError) throw memberError;
      let identity: Omit<FamilyIdentity, "members"> | null = membership
        ? { familyId: String(membership.family_id), role: membership.role as FamilyRole }
        : null;
      if (!identity) {
        if (activeSession.user.app_metadata?.bebestat_onboarding !== "OWNER") {
          if (!cancelled) { setNeedsInvite(true); setReady(true); }
          return;
        }
        const { data, error: createError } = await client!.rpc("create_family_with_owner", { p_name: "우리 가족", p_timezone: "Asia/Tokyo" });
        if (createError) throw createError;
        const row = Array.isArray(data) ? data[0] : data;
        identity = row ? { familyId: String(row.family_id), role: row.member_role as FamilyRole } : null;
      }
      if (!identity) throw new Error("가족 정보를 만들지 못했어요");
      const { data: memberRows, error: membersError } = await client!.from("family_members").select("user_id, role").eq("family_id", identity.familyId).order("joined_at");
      if (membersError) throw membersError;
      const members = (memberRows ?? []).map((row) => ({ userId: String(row.user_id), role: row.role as FamilyRole }));
      await CareRepository.adoptLocalScope(await getBebeStatDatabase(), identity.familyId);
      if (!cancelled) {
        const nextFamily = { ...identity, members };
        setFamily(nextFamily);
        writeCachedFamilyIdentity(window.localStorage, {
          userId: activeSession.user.id,
          email: activeSession.user.email ?? "",
          familyId: nextFamily.familyId,
          role: nextFamily.role,
          members: nextFamily.members,
        });
        setReady(true);
      }
    }
    void prepareFamily().catch((cause) => {
      if (cancelled) return;
      if (!navigator.onLine && restoreCachedIdentity(activeSession.user.id)) return;
      setError(cause instanceof Error ? cause.message : "가족 정보를 불러오지 못했어요");
      setReady(true);
    });
    return () => { cancelled = true; };
  }, [client, restoreCachedIdentity, session]);

  async function signOut() {
    if (!client) return;
    const db = await getBebeStatDatabase();
    if (family) {
      await CareRepository.assertScopeHasNoPendingRecords(db, family.familyId);
    }
    await clearAllFamilyChildPhotoCache(db).catch(() => undefined);
    await clearRetiredDeviceRecords(db);
    if (family) {
      await CareRepository.purgeScope(db, family.familyId);
      try { clearOutfitFeedback(window.localStorage, family.familyId); } catch { /* Device storage access can be blocked. */ }
    }
    try { clearRetiredAuthSession(window.localStorage); } catch { /* Device storage access can be blocked. */ }
    await disableFeedingNotifications(true).catch(() => undefined);
    clearCachedFamilyIdentity(window.localStorage);
    if (session) await client.auth.signOut();
    setOfflineActor(null);
    setFamily(null);
    setSession(null);
    setReady(true);
    setLocale(resolveInitialLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY), navigator.languages));
  }

  function changeLocale(nextLocale: Locale) {
    setLocale(nextLocale);
    saveLocale(window.localStorage, nextLocale);
  }

  async function acceptInvite(code: string) {
    if (!session || !client) return;
    setInviteBusy(true);
    setError("");
    try {
      const response = await fetch("/api/family/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ code }),
      });
      const result = await response.json().catch(() => ({})) as { familyId?: string; role?: "parent"; code?: string };
      if (!response.ok || !result.familyId || result.role !== "parent") {
        const messages: Record<string, { ko: string; ja: string }> = {
          INVALID_INVITE_CODE: { ko: "8자리 초대코드를 확인해주세요.", ja: "8桁の招待コードをご確認ください。" },
          INVITE_INVALID_OR_EXPIRED: { ko: "코드가 맞지 않거나 만료됐어요. 소유자에게 새 코드를 요청해주세요.", ja: "コードが正しくないか期限切れです。オーナーに新しいコードを依頼してください。" },
          ALREADY_IN_ANOTHER_FAMILY: { ko: "이미 다른 가족에 연결된 계정이에요.", ja: "すでに別の家族に接続されているアカウントです。" },
          FAMILY_FULL: { ko: "이미 두 번째 부모가 가족에 연결돼 있어요.", ja: "すでに2人目の保護者が家族に接続されています。" },
        };
        throw new Error(messages[result.code ?? ""]?.[locale] ?? (locale === "ko" ? "가족에 연결하지 못했어요." : "家族に接続できませんでした。"));
      }
      await CareRepository.adoptLocalScope(await getBebeStatDatabase(), result.familyId);
      const { data: memberRows, error: membersError } = await client.from("family_members").select("user_id, role").eq("family_id", result.familyId).order("joined_at");
      if (membersError) throw membersError;
      const nextFamily: FamilyIdentity = { familyId: result.familyId, role: "parent", members: (memberRows ?? []).map((row) => ({ userId: String(row.user_id), role: row.role as FamilyRole })) };
      setFamily(nextFamily);
      writeCachedFamilyIdentity(window.localStorage, {
        userId: session.user.id,
        email: session.user.email ?? "",
        familyId: nextFamily.familyId,
        role: nextFamily.role,
        members: nextFamily.members,
      });
      setNeedsInvite(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (locale === "ko" ? "가족에 연결하지 못했어요." : "家族に接続できませんでした。"));
    } finally {
      setInviteBusy(false);
    }
  }

  async function createInvite(email: string): Promise<InviteResponse> {
    if (!session) throw new Error(locale === "ko" ? "다시 로그인해주세요." : "もう一度ログインしてください。");
    const response = await fetch("/api/family/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ email }),
    });
    const result = await response.json().catch(() => ({})) as Partial<InviteResponse> & { code?: string };
    if (!response.ok || !result.code || !result.expiresAt || !result.invitedEmail) {
      const messages: Record<string, { ko: string; ja: string }> = {
        INVALID_EMAIL: { ko: "이메일 주소를 확인해주세요.", ja: "メールアドレスをご確認ください。" },
        CANNOT_INVITE_SELF: { ko: "본인 이메일이 아닌 아내분 이메일을 입력해주세요.", ja: "ご本人以外のメールアドレスを入力してください。" },
        FAMILY_FULL: { ko: "이미 두 번째 부모가 가족에 연결돼 있어요.", ja: "すでに2人目の保護者が家族に接続されています。" },
        OWNER_REQUIRED: { ko: "가족 소유자만 초대할 수 있어요.", ja: "家族のオーナーのみ招待できます。" },
      };
      throw new Error(messages[result.code ?? ""]?.[locale] ?? (locale === "ko" ? "초대코드를 만들지 못했어요." : "招待コードを作成できませんでした。"));
    }
    return result as InviteResponse;
  }

  if (!configured) return <BebeStatApp appVersion={appVersion} />;
  if (!ready) return <div className="prototype-root" data-theme="light"><div className="app-frame"><div className="loading-state auth-loading"><Image src={appIcon} unoptimized alt="" width="64" height="64" preload /><strong>BebeStat</strong><span>{locale === "ko" ? "가족 기록을 준비하고 있어요" : "家族の記録を準備しています"}</span><a className="rescue-link" href="/rescue">{locale === "ko" ? "서버 없이 이 기기 기록 백업" : "サーバーなしで端末の記録をバックアップ"}</a></div></div></div>;
  if (!session && !offlineActor && client) return <div className="prototype-root login-root" data-theme="light"><div className="app-frame"><AuthScreen client={client} locale={locale} onLocale={changeLocale} /></div></div>;
  if (needsInvite && session) return <div className="prototype-root" data-theme="light"><div className="app-frame"><InviteAcceptScreen locale={locale} email={session.user.email ?? ""} busy={inviteBusy} error={error} onAccept={acceptInvite} onSignOut={signOut} /></div></div>;
  if (error || !family) return <div className="prototype-root" data-theme="light"><div className="app-frame"><div className="loading-state error-state"><strong>{locale === "ko" ? "연결하지 못했어요" : "接続できませんでした"}</strong><span>{error}</span><button onClick={() => window.location.reload()}>{locale === "ko" ? "다시 시도" : "再試行"}</button><a className="rescue-link" href="/rescue">{locale === "ko" ? "서버 없이 이 기기 기록 백업" : "サーバーなしで端末の記録をバックアップ"}</a></div></div></div>;
  const actorId = session?.user.id ?? offlineActor?.userId ?? null;
  const authEmail = session?.user.email ?? offlineActor?.email ?? "";
  return <BebeStatApp key={family.familyId + ":" + (actorId ?? "")} appVersion={appVersion} scopeId={family.familyId} actorId={actorId} familyRecorders={family.members} authEmail={authEmail} role={family.role} onCreateInvite={session ? createInvite : undefined} onSignOut={signOut} />;
}
