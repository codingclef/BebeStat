import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AiChatPreview } from "@/components/AiChatPreview";
import { getAiRuntimeFlags } from "@/lib/ai-runtime";
import { isAiUiPreviewEnabled } from "@/lib/ai-ui-preview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI 화면 내부 검증 · BebeStat",
  robots: { index: false, follow: false },
};

export default function AiPreviewPage() {
  if (!isAiUiPreviewEnabled()) notFound();
  const flags = getAiRuntimeFlags();
  return <AiChatPreview connectApi={flags.featureEnabled && flags.newTurnsEnabled && flags.provider === "mock"} />;
}
