import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AiChatPreview } from "@/components/AiChatPreview";
import { getAiRuntimeFlags } from "@/lib/ai-runtime";
import { isAiUiPreviewEnabled } from "@/lib/ai-ui-preview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI에게 묻기 · BebeStat",
  robots: { index: false, follow: false },
};

export default function AiPreviewPage() {
  if (!isAiUiPreviewEnabled()) notFound();
  const flags = getAiRuntimeFlags();
  const connectApi = flags.featureEnabled && flags.provider !== null;
  return <AiChatPreview connectApi={connectApi} liveBeta={flags.provider === "openai"} newTurnsEnabled={flags.newTurnsEnabled} />;
}
