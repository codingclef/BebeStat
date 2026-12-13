import type { Metadata } from "next";
import { EmergencyBackup } from "@/components/EmergencyBackup";

export const metadata: Metadata = {
  title: "기기 기록 백업 · BebeStat",
  description: "Supabase 연결 없이 이 기기에 남은 BebeStat 기록을 암호화해 보관합니다.",
};

export default function RescuePage() {
  return <div className="prototype-root" data-theme="light"><div className="app-frame"><EmergencyBackup /></div></div>;
}
