"use client";

import Image from "next/image";
import Link from "next/link";
import appIcon from "@/public/bebestat-icon-192.png";
import { useEffect, useState } from "react";
import type { Locale } from "@/lib/domain";
import { documentLanguage } from "@/lib/device-preferences";
import { defaultRoomTemperature, garments, outfitFor, outfitModes, type GarmentId, type OutfitMode } from "@/lib/outfits";
import { aboutCopy } from "./about-copy";
import { RecordDemo, type DemoView } from "./RecordDemo";
import styles from "./about.module.css";

type AboutCopy = (typeof aboutCopy)[Locale];

const GITHUB_URL = "https://github.com/codingclef/BebeStat";
const demoTemperatures = { home: defaultRoomTemperature("home"), out: 13, sleep: defaultRoomTemperature("sleep") };
const sampleAgeMonths = 0;
const demoTemperatureRange = { min: 5, max: 30 };
const sheetSize = { clothes: 3, layers: 3, extras: 4, "socks-hats": 2, winter: 2 };

function OutfitPiece({ id, locale, none }: { id?: GarmentId; locale: Locale; none: string }) {
  if (!id) return <><span className={styles.garment} aria-hidden="true">—</span>{none}</>;

  const piece = garments[id];
  const image = "image" in piece
    ? { backgroundImage: `url(${piece.image})`, backgroundSize: "contain", backgroundPosition: "center" }
    : {
      backgroundImage: `url(/outfits/${piece.sheet}-v1.webp)`,
      backgroundSize: `${sheetSize[piece.sheet] * 100}%`,
      backgroundPosition: `${piece.cell % sheetSize[piece.sheet] * 100 / (sheetSize[piece.sheet] - 1)}% ${Math.floor(piece.cell / sheetSize[piece.sheet]) * 100 / (sheetSize[piece.sheet] - 1)}%`,
    };

  return <><span className={styles.garment} aria-hidden="true" style={image} />{piece.label[locale]}</>;
}

function OutfitDemo({ locale, copy }: { locale: Locale; copy: AboutCopy }) {
  const [mode, setMode] = useState<OutfitMode>("home");
  const [temperatures, setTemperatures] = useState(demoTemperatures);
  const temperature = temperatures[mode];
  const pieces = outfitFor(mode, sampleAgeMonths, temperature) ?? [];
  const extras = pieces.flatMap((group) => group.slice(1));

  function changeTemperature(delta: number) {
    setTemperatures((current) => ({
      ...current,
      [mode]: Math.max(demoTemperatureRange.min, Math.min(demoTemperatureRange.max, current[mode] + delta)),
    }));
  }

  return (
    <div id="outfit" className={styles.stage} tabIndex={-1}>
      <section className={styles.demo} aria-labelledby="outfit-title">
        <header>
          <h3 id="outfit-title">{copy.outfitControls}</h3>
          <small>{copy.sampleAge}</small>
        </header>
        <div className={styles.tabs} role="group" aria-labelledby="outfit-title">
          {outfitModes.map((option) => (
            <button key={option} type="button" aria-pressed={mode === option} onClick={() => setMode(option)}>
              {copy.modes[option]}
            </button>
          ))}
        </div>
        <div className={styles.temperature}>
          <div>
            <label htmlFor="outfit-temperature">{copy.temperatures[mode]}</label>
            <small>{copy.sampleTemperature}</small>
          </div>
          <div className={styles.stepper}>
            <button type="button" aria-label={copy.colder} onClick={() => changeTemperature(-1)} disabled={temperature === demoTemperatureRange.min}>−</button>
            <output id="outfit-temperature">{temperature}°C</output>
            <button type="button" aria-label={copy.warmer} onClick={() => changeTemperature(1)} disabled={temperature === demoTemperatureRange.max}>+</button>
          </div>
        </div>
        <div aria-live="polite">
          <dl className={styles.outfits} data-mode={mode}>
            {copy.categories[mode].map((category, index) => (
              <div key={index}>
                <dt>{category}</dt>
                <dd><OutfitPiece id={pieces[index]?.[0]} locale={locale} none={copy.none} /></dd>
              </div>
            ))}
          </dl>
          <p className={styles.outfitExtra}>
            {extras.length > 0 && <>{copy.extra} · {extras.map((id) => garments[id].label[locale]).join(locale === "ja" ? "、" : ", ")}</>}
          </p>
        </div>
      </section>
    </div>
  );
}

export function AboutPage() {
  const [locale, setLocale] = useState<Locale>("ko");
  const [view, setView] = useState<DemoView>("home");
  const copy = aboutCopy[locale];
  const lang = documentLanguage(locale);

  useEffect(() => {
    const previousLanguage = document.documentElement.lang;
    document.documentElement.lang = lang;
    document.title = copy.title;
    return () => { document.documentElement.lang = previousLanguage; };
  }, [lang, copy.title]);

  useEffect(() => {
    function selectFromAnchor() {
      if (window.location.hash === "#analysis") setView("analysis");
      if (window.location.hash === "#growth") setView("growth");
      if (window.location.hash === "#record" || !window.location.hash) setView("home");
    }
    selectFromAnchor();
    window.addEventListener("hashchange", selectFromAnchor);
    return () => window.removeEventListener("hashchange", selectFromAnchor);
  }, []);

  function openPreview(next: DemoView) {
    setView(next);
    window.requestAnimationFrame(() => document.getElementById("about-" + next + "-tab")?.focus({ preventScroll: true }));
  }

  return (
    <div className={styles.page} id="top" lang={lang}>
      <a className={styles.skip} href="#about-main">{copy.skip}</a>
      <header className={styles.header}>
        <div className={`${styles.container} ${styles.headerInner}`}>
          <a href="#top" className={styles.brand}><Image src={appIcon} unoptimized width={32} height={32} alt="" />BebeStat</a>
          <div className={styles.headerRight}>
            <a className={styles.headerLink} href="#outfit">{copy.navOutfit}</a>
            <a className={styles.headerLink} href="#specs">{copy.navArchitecture}</a>
            <Link className={styles.headerLogin} href="/" prefetch={false}>{copy.loginLink}</Link>
            <div className={styles.language} role="group" aria-label={copy.language}>
              <button type="button" lang="ko" aria-pressed={locale === "ko"} onClick={() => setLocale("ko")}>한국어</button>
              <button type="button" lang="ja" aria-pressed={locale === "ja"} onClick={() => setLocale("ja")}>日本語</button>
            </div>
          </div>
        </div>
      </header>

      <main id="about-main" tabIndex={-1}>
        <section className={`${styles.container} ${styles.hero}`} aria-labelledby="hero-title">
          <div className={styles.intro}>
            <div className={styles.beta}>{copy.beta}</div>
            <h1 id="hero-title"><span>{copy.hero[0]}</span>{" "}<span>{copy.hero[1]}</span></h1>
            <p>{copy.intro}</p>
            <div className={styles.actions}>
              <a className={`${styles.button} ${styles.primary}`} href="#record" onClick={() => openPreview("home")}>{copy.tryHome}</a>
              <a className={styles.button} href="#growth" onClick={() => openPreview("growth")}>{copy.tryGrowth}</a>
              <a className={styles.button} href="#analysis" onClick={() => openPreview("analysis")}>{copy.tryAnalysis}</a>
            </div>
          </div>
          <RecordDemo locale={locale} view={view} setView={setView} />
        </section>

        <div className={styles.storyWrap}>
          <section className={`${styles.container} ${styles.story}`} aria-labelledby="outfit-story-title">
            <div className={styles.storyCopy}>
              <p className={styles.label}>{copy.outfitLabel}</p>
              <h2 id="outfit-story-title">{copy.outfitStory}</h2>
              <p>{copy.outfitIntro}</p>
            </div>
            <OutfitDemo locale={locale} copy={copy} />
          </section>
        </div>

        <section id="specs" className={`${styles.container} ${styles.archSection}`} aria-labelledby="specs-title" tabIndex={-1}>
          <div className={styles.archHeading}>
            <p className={styles.label}>{copy.archLabel}</p>
            <h2 id="specs-title">{copy.archTitle}</h2>
            <p>{copy.archIntro}</p>
          </div>

          <ol className={styles.flowStrip}>
            {copy.flowSteps.map((item) => (
              <li key={item.step} className={styles.flowItem}>
                <small>{item.step}</small>
                <strong>{item.title}</strong>
                <span>{item.body}</span>
              </li>
            ))}
          </ol>

          <div className={styles.archGrid}>
            {copy.archCards.map((card) => (
              <article key={card.tag} className={styles.archCard}>
                <span className={styles.archTag}>{card.tag}</span>
                <h3>{card.title}</h3>
                <p>{card.body}</p>
              </article>
            ))}
          </div>

          <div className={styles.notesPanel}>
            <div className={styles.notesHeader}>
              <h3>{copy.notesTitle}</h3>
              <small>{copy.notesSubtitle}</small>
            </div>
            <div>
              {copy.notes.map(([heading, body], index) => (
                <details key={index} className={styles.noteItem}>
                  <summary>{heading}</summary>
                  <p>{body}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <div className={styles.ctaWrap}>
          <section className={`${styles.container} ${styles.ctaSection}`} aria-labelledby="beta-cta-title">
            <div>
              <h2 id="beta-cta-title">{copy.ctaTitle}</h2>
              <p>{copy.ctaBody}</p>
            </div>
            <div className={styles.actions}>
              <Link className={`${styles.button} ${styles.primary}`} href="/" prefetch={false}>{copy.loginLink}</Link>
              <a className={styles.button} href={GITHUB_URL} target="_blank" rel="noopener noreferrer">{copy.githubLink} ↗</a>
            </div>
          </section>
        </div>
      </main>
      <footer><div className={styles.container}>{copy.footerTagline}</div></footer>
    </div>
  );
}
