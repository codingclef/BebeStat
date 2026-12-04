import { HaruwaRoot } from "@/components/HaruwaRoot";
import { version } from "@/package.json";

export default function Home() {
  return <HaruwaRoot appVersion={version} />;
}
