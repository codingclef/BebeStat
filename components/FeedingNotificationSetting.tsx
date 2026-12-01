"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@/lib/domain";
import { disableFeedingNotifications, enableFeedingNotifications, feedingNotificationAvailability, type FeedingNotificationAvailability } from "@/lib/feeding-notifications-client";

export function feedingNotificationTiming(locale: Locale) {
  return locale === "ko"
    ? "수유 알림의 발송 기준은 수유 시작 후 모유·유축 모유 3시간, 분유 3시간 30분이에요."
    : "通知の配信基準は、授乳開始から母乳・搾乳した母乳は3時間、ミルクは3時間30分です。";
}

export function FeedingNotificationSetting({ familyId, locale }: { familyId: string; locale: Locale }) {
  const [status, setStatus] = useState<FeedingNotificationAvailability | "loading" | "error">("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void feedingNotificationAvailability().then((value) => { if (!cancelled) setStatus(value); }).catch(() => { if (!cancelled) setStatus("error"); });
    return () => { cancelled = true; };
  }, []);

  async function toggle() {
    if (busy || status === "unsupported") return;
    setBusy(true);
    try {
      if (status === "enabled") {
        await disableFeedingNotifications();
        setStatus("disabled");
      } else if (status === "denied" || status === "update-required" || status === "error") {
        const next = await feedingNotificationAvailability();
        if (next === "disabled") {
          await enableFeedingNotifications(familyId, locale);
          setStatus("enabled");
        } else {
          setStatus(next);
        }
      } else {
        await enableFeedingNotifications(familyId, locale);
        setStatus("enabled");
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setStatus(message === "PERMISSION_DENIED" ? "denied" : message === "UPDATE_REQUIRED" ? "update-required" : "error");
    } finally {
      setBusy(false);
    }
  }

  const detail = status === "denied"
    ? (locale === "ko" ? "기기 설정에서 하루와 알림을 허용해주세요." : "端末設定でHARUWAの通知を許可してください。")
    : status === "unsupported"
      ? (locale === "ko" ? "이 브라우저에서는 지원하지 않아요. iPhone은 홈 화면에 추가한 뒤 사용할 수 있어요." : "このブラウザでは利用できません。iPhoneではホーム画面に追加してからご利用ください。")
      : status === "update-required"
        ? (locale === "ko" ? "새 알림 기능을 적용하려면 열려 있는 하루와를 모두 닫고 다시 열어주세요." : "新しい通知機能を反映するには、開いているHARUWAをすべて閉じて再度開いてください。")
        : status === "error"
          ? (locale === "ko" ? "알림 설정을 저장하지 못했어요. 연결을 확인하고 다시 시도해주세요." : "通知設定を保存できませんでした。接続を確認して再度お試しください。")
          : null;
  const enabled = status === "enabled";
  const recheck = status === "denied" || status === "update-required" || status === "error";

  return <section className="setting-section notification-setting">
    <div className="setting-copy">
      <strong>{locale === "ko" ? "수유 알림" : "授乳のお知らせ"}</strong>
      <span>{feedingNotificationTiming(locale)}</span>
      <span>{locale === "ko" ? "홈에서 정한 예상 간격은 홈 화면에 적용돼요. 수신 시각은 연결과 기기 상태에 따라 달라질 수 있어요." : "設定した予想間隔はホーム画面に適用されます。受信時刻は通信や端末の状態によって変わる場合があります。"}</span>
      {detail && <span>{detail}</span>}
    </div>
    <button type="button" role="switch" aria-checked={enabled} aria-label={recheck ? (locale === "ko" ? "수유 알림 상태 다시 확인" : "授乳通知の状態を再確認") : (locale === "ko" ? "수유 알림 받기" : "授乳のお知らせを受け取る")} className={`notification-switch${enabled ? " active" : ""}`} disabled={busy || status === "loading" || status === "unsupported"} onClick={() => void toggle()}>
      <span aria-hidden="true" />{busy ? (locale === "ko" ? "확인 중" : "確認中") : enabled ? (locale === "ko" ? "알림 켜짐" : "通知オン") : recheck ? (locale === "ko" ? "상태 다시 확인" : "状態を再確認") : (locale === "ko" ? "알림 받기" : "通知を受け取る")}
    </button>
  </section>;
}
