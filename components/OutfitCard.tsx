"use client";

import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Baby, Locale } from "@/lib/domain";
import {
  defaultRoomTemperature, garments, outfitAgeMonths, outfitFor, outfitModes, rainGear, readRoomTemperature,
  roomTemperatureLimits, saveRoomTemperature, type GarmentId, type OutfitMode,
} from "@/lib/outfits";
import {
  fetchOutfitWeather, findWeatherPlaces, getWeatherLocation, isCurrentWeather, weatherAttribution,
  type Coordinates, type Weather, type WeatherPlace,
} from "@/lib/outfit-weather";
import { SunIcon } from "./Icons";
import styles from "./OutfitCard.module.css";

const copy = {
  ko: {
    title: "오늘 뭐 입힐까요?", home: "집에서", out: "외출", sleep: "잠잘 때",
    room: "실내 온도", bedroom: "침실 온도", example: "예시 온도", lower: "1도 낮추기", higher: "1도 높이기",
    base: "내의", indoors: "실내복", extra: "덧입기", outdoors: "외출복", outer: "겉옷",
    accessories: "소품", pajamas: "잠옷", sleeper: "수면조끼", cover: "덮는 침구", none: "없음",
    ages: "생후 0개월부터 만 3세 전까지 복장 예시를 제공해요.",
    homeNote: "아이의 땀이나 열감을 살펴 겹을 조절해요.",
    hotRoom: "실내 온도를 낮추는 게 먼저예요. 아이가 땀을 흘리거나 몸통이 뜨겁지 않은지 살펴요.",
    sleepNote: "수면조끼는 몸에 잘 맞고 팔이 자유로운 제품을 써요. 아이가 덥지 않은지 살펴요.",
    infantNote: "1세 미만은 이불을 덮지 않고, 몸에 맞는 수면조끼나 실내 온도로 조절해요.",
    safeSleep: "안전한 수면 안내",
    outdoorNote: "실내에 들어가면 겉옷을 벗기기 쉽게 준비해요.",
    checkWeather: "현재 위치로 날씨 보기", area: "지역 선택", changeArea: "지역 변경", refresh: "예보 새로고침",
    here: "현재 위치", forecast: "현재 예보", disclosure: "날씨 조회에 필요한 근사 위치를 Open-Meteo에 보내요.",
    city: "시·구·시정촌 이름", search: "검색", loading: "불러오는 중…", noPlaces: "검색 결과가 없어요. 시·구를 빼거나 일본어로 검색해보세요. 예: 新宿",
    searchFailed: "지역을 검색하지 못했어요. 다시 시도해주세요.", locationFailed: "현재 위치를 확인할 수 없어요. 지역을 직접 선택할 수 있어요.",
    weatherFailed: "예보를 불러오지 못했어요. 다시 시도해주세요.", stale: "예보 시간이 지났어요. 새로고침해서 확인해주세요.",
    rainGear: "비 오는 날 준비물", clear: "맑음", cloud: "구름", fog: "안개", rain: "비", snow: "눈", thunder: "뇌우",
  },
  ja: {
    title: "今日、何を着せる？", home: "おうち", out: "おでかけ", sleep: "ねんね",
    room: "室温", bedroom: "寝室の温度", example: "入力例", lower: "1度下げる", higher: "1度上げる",
    base: "肌着", indoors: "部屋着", extra: "重ね着", outdoors: "ウェア", outer: "アウター",
    accessories: "小物", pajamas: "パジャマ", sleeper: "スリーパー", cover: "掛け物", none: "なし",
    ages: "生後0か月から3歳になる前までの服装例を表示します。",
    homeNote: "汗やほてりを見ながら重ね着を調整しましょう。",
    hotRoom: "まず室温を下げましょう。汗ばんでいたり、胸や背中が熱くなっていないか確認してください。",
    sleepNote: "体に合い腕が自由に動くスリーパーを選び、暑くないか確認しましょう。",
    infantNote: "1歳までは掛け布団を使わず、体に合うスリーパーや室温で調整しましょう。",
    safeSleep: "安全な睡眠について",
    outdoorNote: "室内に入ったら脱がせやすい上着を用意しましょう。",
    checkWeather: "現在地の天気を見る", area: "地域を選ぶ", changeArea: "地域を変更", refresh: "予報を更新",
    here: "現在地", forecast: "現在の予報", disclosure: "天気の取得に必要なおおよその位置をOpen-Meteoに送信します。",
    city: "市区町村名", search: "検索", loading: "取得中…", noPlaces: "結果が見つかりません。市・区を省いて検索してください。例：新宿",
    searchFailed: "地域を検索できませんでした。もう一度お試しください。", locationFailed: "現在地を確認できません。地域を指定できます。",
    weatherFailed: "予報を取得できませんでした。もう一度お試しください。", stale: "予報の時刻を過ぎました。更新して確認してください。",
    rainGear: "雨の日の持ち物", clear: "晴れ", cloud: "くもり", fog: "霧", rain: "雨", snow: "雪", thunder: "雷雨",
  },
} as const;

const sheetSize = { clothes: 3, layers: 3, extras: 4, "socks-hats": 2, winter: 2 };

function OutfitPiece({ piece, locale }: { piece?: GarmentId; locale: Locale }) {
  if (!piece) return <><span className={styles.art} aria-hidden="true">–</span>{copy[locale].none}</>;
  const { label, sheet, cell } = garments[piece];
  const size = sheetSize[sheet];
  const x = cell % size * 100 / (size - 1);
  const y = Math.floor(cell / size) * 100 / (size - 1);
  return <>
    <span className={styles.art} aria-hidden="true" style={{
      backgroundImage: `url(/outfits/${sheet}-v1.webp)`,
      backgroundSize: `${size * 100}%`,
      backgroundPosition: `${x}% ${y}%`,
    }} />
    <span>{label[locale]}</span>
  </>;
}

function OutfitItems({ items, labels, locale, rain }: {
  items: ReturnType<typeof outfitFor>;
  labels: readonly string[];
  locale: Locale;
  rain: boolean;
}) {
  if (!items) return null;
  const extra = items.flatMap((group, index) => group.slice(1).map((piece) => ({ piece, label: labels[index] })));
  return <div aria-live="polite">
    <dl className={styles.items} data-columns={labels.length}>
      {labels.map((label, index) => <div key={label}>
        <dt>{label}</dt>
        <dd><OutfitPiece piece={items[index]?.[0]} locale={locale} /></dd>
      </div>)}
    </dl>
    {extra.length > 0 && <ul className={styles.extra}>
      {extra.map(({ piece, label }) => <li key={piece}><span className={styles.category}>{label}</span><OutfitPiece piece={piece} locale={locale} /></li>)}
    </ul>}
    {rain && <><p className={styles.note}>{copy[locale].rainGear}</p><ul className={styles.extra}>
      {rainGear.map((piece) => <li key={piece}><OutfitPiece piece={piece} locale={locale} /></li>)}
    </ul></>}
  </div>;
}

type Area = { point: Coordinates; label?: string };
type Forecast = { data: Weather; area: Area };

export function OutfitCard({ baby, locale, now }: { baby: Baby; locale: Locale; now: number }) {
  const t = copy[locale];
  const id = useId();
  const [mode, setMode] = useState<OutfitMode>("home");
  const [room, setRoom] = useState(() => {
    try {
      return { home: readRoomTemperature(window.localStorage, "home"), sleep: readRoomTemperature(window.localStorage, "sleep") };
    } catch {
      return { home: null, sleep: null };
    }
  });
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [area, setArea] = useState<Area | null>(null);
  const [weatherError, setWeatherError] = useState<"locationFailed" | "weatherFailed" | null>(null);
  const [weatherBusy, setWeatherBusy] = useState(false);
  const [areaOpen, setAreaOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<WeatherPlace[]>([]);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "empty" | "error">("idle");
  const requestPending = useRef(false);
  const areaInput = useRef<HTMLInputElement>(null);
  const areaToggle = useRef<HTMLButtonElement>(null);
  const months = outfitAgeMonths(baby.birthDate, now);
  const supportedAge = months !== null && months < 36;
  const current = forecast && isCurrentWeather(forecast.data, now) ? forecast : null;
  const roomInput = mode !== "out" ? room[mode] : null;
  const temp = mode === "out" ? current?.data.temperature : roomInput ?? defaultRoomTemperature(mode);
  const items = supportedAge && temp !== undefined ? outfitFor(mode, months, temp) : null;
  const labels = mode === "home" ? [t.base, t.indoors, t.extra]
    : mode === "out" ? [t.base, t.outdoors, t.outer, t.accessories]
    : items?.[3]?.length ? [t.base, t.pajamas, t.sleeper, t.cover] : [t.base, t.pajamas, t.sleeper];

  function tabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const index = outfitModes.indexOf(mode);
    const move = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 };
    if (!Object.hasOwn(move, event.key)) return;
    event.preventDefault();
    const next = outfitModes[move[event.key as keyof typeof move]];
    setMode(next);
    document.getElementById(`${id}-${next}`)?.focus();
  }

  function step(delta: number) {
    if (mode === "out" || temp === undefined) return;
    const next = temp + delta;
    if (next < roomTemperatureLimits.min || next > roomTemperatureLimits.max) return;
    setRoom({ ...room, [mode]: next });
    try { saveRoomTemperature(window.localStorage, mode, next); } catch { /* Storage access may be blocked. */ }
  }

  async function loadWeather(selected?: Area) {
    if (requestPending.current) return;
    requestPending.current = true;
    setWeatherBusy(true);
    setWeatherError(null);
    setAreaOpen(false);
    setForecast(null);
    setArea(selected ?? null);
    try {
      let target = selected;
      if (!target) {
        try {
          target = { point: await getWeatherLocation() };
        } catch {
          setWeatherError("locationFailed");
          return;
        }
      }
      setArea(target);
      const data = await fetchOutfitWeather(target.point);
      setForecast({ data, area: target });
    } catch {
      setWeatherError("weatherFailed");
    } finally {
      requestPending.current = false;
      setWeatherBusy(false);
      if (selected?.label) requestAnimationFrame(() => areaToggle.current?.focus());
    }
  }

  async function searchArea(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (query.trim().length < 2 || requestPending.current) return;
    requestPending.current = true;
    setSearchState("loading");
    setPlaces([]);
    try {
      const results = await findWeatherPlaces(query, locale);
      setPlaces(results);
      setSearchState(results.length ? "idle" : "empty");
    } catch {
      setSearchState("error");
    } finally {
      requestPending.current = false;
    }
  }

  const areaButton = (
    <button ref={areaToggle} className={styles.areaButton} type="button" aria-expanded={areaOpen} aria-controls={`${id}-area`} disabled={weatherBusy || searchState === "loading"} onClick={() => {
      if (!areaOpen) {
        setPlaces([]);
        setSearchState("idle");
        requestAnimationFrame(() => areaInput.current?.focus());
      }
      setAreaOpen(!areaOpen);
    }}>{current ? t.changeArea : t.area}</button>
  );

  return <section className={styles.section} aria-labelledby={`${id}-title`}>
    <div className={styles.card}>
      <h2 id={`${id}-title`}>{t.title}</h2>
      <div className={styles.tabs} role="tablist" aria-labelledby={`${id}-title`}>
        {outfitModes.map((name) => <button key={name} id={`${id}-${name}`} aria-controls={`${id}-panel-${name}`}
          aria-selected={name === mode} tabIndex={name === mode ? 0 : -1} role="tab" type="button" onKeyDown={tabKey} onClick={() => setMode(name)}>{t[name]}</button>)}
      </div>
      {outfitModes.filter((name) => name !== mode).map((name) => <div key={name} id={`${id}-panel-${name}`} hidden />)}
      <div className={styles.panel} role="tabpanel" id={`${id}-panel-${mode}`} aria-labelledby={`${id}-${mode}`} tabIndex={0}>
        {!supportedAge ? <p className={styles.note}>{t.ages}</p> : mode !== "out" ? <>
          <div className={styles.temperature}>
            <span>{mode === "home" ? t.room : t.bedroom}{roomInput === null && <small>{t.example}</small>}</span>
            <div className={styles.stepper}>
              <button type="button" aria-label={`${mode === "home" ? t.room : t.bedroom} ${t.lower}`} disabled={temp === roomTemperatureLimits.min} onClick={() => step(-1)}>−</button>
              <output>{temp}°C</output>
              <button type="button" aria-label={`${mode === "home" ? t.room : t.bedroom} ${t.higher}`} disabled={temp === roomTemperatureLimits.max} onClick={() => step(1)}>+</button>
            </div>
          </div>
          {temp !== undefined && temp >= 27 && <p className={styles.note}>{t.hotRoom}</p>}
          <OutfitItems items={items} labels={labels} locale={locale} rain={false} />
          <p className={styles.note}>{mode === "home" ? t.homeNote : months < 12 ? `${t.infantNote} ${t.sleepNote}` : t.sleepNote}</p>
          {mode === "sleep" && <a className={styles.credit} href="https://www.cfa.go.jp/policies/boshihoken/kenkou/sids" target="_blank" rel="noreferrer">{t.safeSleep}</a>}
        </> : <>
          {!current && <p className={styles.note} role="status">{weatherBusy ? t.loading : weatherError ? t[weatherError] : forecast ? t.stale : t.disclosure}</p>}
          <div className={current ? styles.temperature : styles.actions}>
            {current ? <span className={styles.weather}>{current.data.kind === "clear" && <SunIcon />}
              <span><small>{current.area.label ?? t.here} · {t.forecast}</small><strong>{current.data.temperature}°C · {t[current.data.kind]}</strong></span>
            </span> : <button className={styles.primary} type="button"
              disabled={weatherBusy || searchState === "loading"} onClick={() => void loadWeather(area?.label ? area : undefined)}>
              {area ? t.refresh : t.checkWeather}
            </button>}
            {areaButton}
          </div>
          <div id={`${id}-area`} hidden={!areaOpen}>
            <form className={styles.actions} onSubmit={searchArea}>
              <input ref={areaInput} type="search" aria-label={t.city} placeholder={t.city} value={query} minLength={2} maxLength={64}
                disabled={searchState === "loading"} onChange={(event) => { setQuery(event.target.value); setPlaces([]); setSearchState("idle"); }} />
              <button type="submit" disabled={query.trim().length < 2 || searchState === "loading"}>{t.search}</button>
            </form>
            {searchState !== "idle" && <p className={styles.note} role="status">{searchState === "loading" ? t.loading : searchState === "empty" ? t.noPlaces : t.searchFailed}</p>}
            {!!places.length && <ul className={styles.places}>{places.map((place) => <li key={place.id}>
              <button type="button" onClick={() => void loadWeather({ point: place, label: place.label })}>{place.label}</button>
            </li>)}</ul>}
          </div>
          <OutfitItems items={items} labels={labels} locale={locale} rain={current?.data.kind === "rain" || current?.data.kind === "thunder"} />
          {current && <p className={styles.note}>{t.outdoorNote}</p>}
          <a className={styles.credit} href={weatherAttribution} target="_blank" rel="noreferrer">Weather data by Open-Meteo</a>
        </>}
      </div>
    </div>
  </section>;
}
