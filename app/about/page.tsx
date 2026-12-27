import type { Metadata } from "next";
import { AboutPage } from "./AboutPage";
import { aboutCopy } from "./about-copy";

export const metadata: Metadata = {
  title: aboutCopy.ko.title,
  description: aboutCopy.ko.intro,
  keywords: ["육아 기록", "아기 수유 기록", "기저귀", "수면 기록", "주간 생활 패턴", "WHO 성장 곡선", "로컬 퍼스트 PWA", "가족 공유"],
};

export default function Page() {
  return <AboutPage />;
}
