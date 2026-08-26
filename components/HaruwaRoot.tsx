"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { CareRepository } from "@/lib/care-repository";
import type { Locale } from "@/lib/domain";
import { getHaruwaDatabase } from "@/lib/local-db";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase-client";
import { HaruwaApp } from "./HaruwaApp";

type FamilyIdentity = { familyId: string; role: "owner" | "parent" };

function AuthScreen({ locale, onLocale }: { locale: Locale; onLocale: (locale: Locale) => void }) {
  const client = getSupabaseClient();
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
        <Image src="/icon.svg" width="68" height="68" alt="" priority />
        <p className="auth-brand">HARUWA</p>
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
      <p className="auth-footnote">{locale === "ko" ? "현재는 초대한 가족만 사용하는 비공개 베타예요." : "現在は招待された家族向けの非公開ベータです。"}</p>
    </main>
  );
}

export function HaruwaRoot() {
  const configured = isSupabaseConfigured();
  const client = getSupabaseClient();
  const [locale, setLocale] = useState<Locale>("ko");
  const [session, setSession] = useState<Session | null>(null);
  const [family, setFamily] = useState<FamilyIdentity | null>(null);
  const [ready, setReady] = useState(!configured);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    void client.auth.getSession().then(({ data }) => { if (!cancelled) { setSession(data.session); if (!data.session) setReady(true); } });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!cancelled) { setSession(nextSession); setFamily(null); setReady(!nextSession); }
    });
    return () => { cancelled = true; listener.subscription.unsubscribe(); };
  }, [client]);

  useEffect(() => {
    if (!client || !session) return;
    let cancelled = false;
    async function prepareFamily() {
      setReady(false);
      setError("");
      const { data: membership, error: memberError } = await client!.from("family_members").select("family_id, role").order("joined_at").limit(1).maybeSingle();
      if (memberError) throw memberError;
      let identity = membership as FamilyIdentity | null;
      if (!identity) {
        const { data, error: createError } = await client!.rpc("create_family_with_owner", { p_name: "우리 가족", p_timezone: "Asia/Tokyo" });
        if (createError) throw createError;
        const row = Array.isArray(data) ? data[0] : data;
        identity = row ? { familyId: String(row.family_id), role: row.member_role as FamilyIdentity["role"] } : null;
      } else {
        identity = { familyId: String((membership as Record<string, unknown>).family_id), role: (membership as Record<string, unknown>).role as FamilyIdentity["role"] };
      }
      if (!identity) throw new Error("가족 정보를 만들지 못했어요");
      await CareRepository.adoptLocalScope(getHaruwaDatabase(), identity.familyId);
      if (!cancelled) { setFamily(identity); setReady(true); }
    }
    void prepareFamily().catch((cause) => { if (!cancelled) { setError(cause instanceof Error ? cause.message : "가족 정보를 불러오지 못했어요"); setReady(true); } });
    return () => { cancelled = true; };
  }, [client, session]);

  async function signOut() {
    if (!client || !family) return;
    await CareRepository.purgeScope(getHaruwaDatabase(), family.familyId);
    await client.auth.signOut();
  }

  if (!configured) return <HaruwaApp />;
  if (!ready) return <div className="prototype-root" data-theme="light"><div className="app-frame"><div className="loading-state auth-loading"><Image src="/icon.svg" alt="" width="64" height="64" priority /><strong>HARUWA</strong><span>{locale === "ko" ? "가족 기록을 준비하고 있어요" : "家族の記録を準備しています"}</span></div></div></div>;
  if (!session) return <div className="prototype-root" data-theme="light"><div className="app-frame"><AuthScreen locale={locale} onLocale={setLocale} /></div></div>;
  if (error || !family) return <div className="prototype-root" data-theme="light"><div className="app-frame"><div className="loading-state error-state"><strong>{locale === "ko" ? "연결하지 못했어요" : "接続できませんでした"}</strong><span>{error}</span><button onClick={() => window.location.reload()}>{locale === "ko" ? "다시 시도" : "再試行"}</button></div></div></div>;
  return <HaruwaApp scopeId={family.familyId} authEmail={session.user.email ?? ""} role={family.role} onSignOut={signOut} />;
}
