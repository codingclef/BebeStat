import { HaruwaRoot } from "@/components/HaruwaRoot";
import { getAiRuntimeFlags } from "@/lib/ai-runtime";

export default function Home() {
  const flags = getAiRuntimeFlags();
  return <HaruwaRoot aiEnabled={flags.featureEnabled && flags.provider !== null} />;
}
