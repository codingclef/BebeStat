import type { Metadata } from "next";
import { AboutPage } from "./AboutPage";
import { aboutCopy } from "./about-copy";

export const metadata: Metadata = {
  title: aboutCopy.ko.title,
  description: aboutCopy.ko.intro,
};

export default function Page() {
  return <AboutPage />;
}
