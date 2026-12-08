import { BebeStatRoot } from "@/components/BebeStatRoot";
import { version } from "@/package.json";

export default function Home() {
  return <BebeStatRoot appVersion={version} />;
}
