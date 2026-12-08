import { readDeviceStorageKey } from "./device-storage-keys";
import type { Locale } from "./domain";
import { localDateKey } from "./time";

export const outfitModes = ["home", "out", "sleep"] as const;
export type OutfitMode = typeof outfitModes[number];
type RoomMode = Exclude<OutfitMode, "out">;
type Sheet = "clothes" | "layers" | "extras" | "socks-hats" | "winter";
type Garment = { label: Record<Locale, string> } & ({ sheet: Sheet; cell: number } | { image: string });

function garment(ko: string, ja: string, sheet: Sheet, cell: number): Garment {
  return { label: { ko, ja }, sheet, cell };
}

function standalone(ko: string, ja: string, filename: string): Garment {
  return { label: { ko, ja }, image: `/outfits/${filename}-v2.webp` };
}

export const garments = {
  shortWrap: garment("짧은 배냇저고리", "短肌着", "layers", 0),
  longWrap: garment("긴 배냇저고리", "コンビ肌着", "layers", 1),
  bodyShort: garment("반소매 보디수트", "半袖ボディ肌着", "clothes", 0),
  bodyLong: garment("긴소매 보디수트", "長袖ボディ肌着", "clothes", 1),
  bodyMesh: garment("메시 보디수트", "メッシュボディ肌着", "clothes", 0),
  separate: garment("반소매 상하 내의", "半袖セパレート肌着", "layers", 2),
  separateLong: garment("긴소매 상하 내의", "長袖セパレート肌着", "winter", 0),
  romper: garment("얇은 롬퍼", "薄手ロンパース", "clothes", 3),
  cover: garment("긴소매 우주복", "カバーオール", "clothes", 2),
  thickCover: standalone("도톰한 우주복", "厚手カバーオール", "thick-cover"),
  twoWay: standalone("투웨이 우주복", "ツーウェイオール", "two-way"),
  thickTwoWay: standalone("도톰한 투웨이 우주복", "厚手ツーウェイオール", "thick-two-way"),
  top: garment("긴소매 상의", "長袖トップス", "layers", 4),
  warmTop: garment("맨투맨", "トレーナー", "layers", 4),
  shortTop: garment("반소매 상의", "半袖トップス", "extras", 13),
  pants: garment("긴바지", "長ズボン", "layers", 5),
  thickPants: garment("도톰한 바지", "厚手パンツ", "layers", 5),
  shorts: garment("반바지", "ハーフパンツ", "extras", 12),
  swaddle: garment("속싸개 천", "おくるみ", "extras", 0),
  gauzeBlanket: garment("거즈 담요", "ガーゼケット", "extras", 1),
  cottonBlanket: garment("면 담요", "綿毛布", "extras", 2),
  vest: garment("조끼", "ベスト", "layers", 6),
  cardigan: garment("얇은 카디건", "薄手カーディガン", "clothes", 4),
  thickCardigan: garment("도톰한 카디건", "厚手カーディガン", "clothes", 5),
  jacket: garment("얇은 점퍼", "薄手アウター", "layers", 7),
  padded: standalone("솜 겉옷", "中綿アウター", "padded"),
  snowsuit: standalone("솜 방한 우주복", "中綿ジャンプスーツ", "snowsuit"),
  cape: standalone("방한 케이프", "防寒ケープ", "cape"),
  rainCape: standalone("발수 케이프", "はっ水ケープ", "cape"),
  pajama: garment("긴소매 잠옷", "長袖パジャマ", "clothes", 6),
  lightPajama: garment("얇은 반소매 잠옷", "薄手半袖パジャマ", "clothes", 7),
  thickPajama: garment("도톰한 잠옷", "厚手パジャマ", "clothes", 6),
  thinSleeper: garment("한 겹 거즈 수면조끼", "1重ガーゼスリーパー", "clothes", 8),
  gauzeSleeper: garment("여섯 겹 거즈 수면조끼", "6重ガーゼスリーパー", "clothes", 8),
  terrySleeper: standalone("타월 소재 수면조끼", "パイルスリーパー", "terry-sleeper"),
  fleeceSleeper: standalone("플리스 수면조끼", "フリーススリーパー", "fleece-sleeper"),
  towelBlanket: standalone("타월 이불", "タオルケット", "towel-blanket"),
  lightQuilt: standalone("가벼운 이불", "軽い掛け布団", "light-quilt"),
  hat: garment("모자", "帽子", "socks-hats", 1),
  mittens: standalone("벙어리장갑", "ミトン", "mittens"),
  gloves: standalone("장갑", "手袋", "gloves"),
  socks: garment("양말", "靴下", "socks-hats", 0),
  legWarmers: garment("레그워머", "レッグウォーマー", "extras", 7),
  coolingPad: garment("유모차 냉감 시트", "ベビーカー用保冷シート", "extras", 8),
  rainCover: garment("유모차 레인커버", "ベビーカー用レインカバー", "extras", 9),
  umbrella: standalone("보호자 우산", "保護者の傘", "umbrella"),
  uvCare: garment("자외선 차단용품", "UV対策用品", "extras", 11),
} as const;

export type GarmentId = keyof typeof garments;
type Choice = GarmentId | readonly GarmentId[] | null;
type Outfit = readonly [Choice, Choice, Choice, Choice?];
type AgeRow = readonly [Outfit, Outfit, Outfit, Outfit, Outfit];
type Matrix = readonly [AgeRow, AgeRow, AgeRow, AgeRow, AgeRow];

// Rows are age groups and columns run from the coldest to the warmest temperature band.
const home: Matrix = [
  [
    [["shortWrap", "longWrap"], "thickTwoWay", "vest"],
    [["shortWrap", "longWrap"], "twoWay", null],
    [["shortWrap", "longWrap"], "twoWay", null],
    ["longWrap", "twoWay", null],
    ["longWrap", null, null],
  ],
  [
    ["bodyLong", "thickCover", "vest"],
    ["bodyLong", "cover", null],
    ["bodyShort", "cover", null],
    ["bodyShort", "romper", null],
    ["bodyMesh", null, null],
  ],
  [
    ["bodyLong", "thickCover", "vest"],
    ["bodyLong", "cover", null],
    ["bodyShort", "cover", null],
    ["bodyShort", "romper", null],
    ["bodyMesh", null, null],
  ],
  [
    ["bodyLong", ["warmTop", "thickPants"], null],
    ["bodyLong", ["top", "pants"], null],
    ["bodyShort", ["top", "pants"], null],
    ["bodyMesh", ["shortTop", "pants"], null],
    ["bodyMesh", ["shortTop", "shorts"], null],
  ],
  [
    ["separateLong", ["warmTop", "thickPants"], null],
    ["separate", ["top", "pants"], null],
    [null, ["top", "pants"], null],
    [null, ["shortTop", "pants"], null],
    [null, ["shortTop", "shorts"], null],
  ],
];

const out: Matrix = [
  [
    [["shortWrap", "longWrap"], "thickTwoWay", "snowsuit", ["hat", "mittens", "socks"]],
    [["shortWrap", "longWrap"], "twoWay", "cape", ["hat", "socks"]],
    [["shortWrap", "longWrap"], "twoWay", "swaddle", "hat"],
    ["shortWrap", "twoWay", "gauzeBlanket", "hat"],
    ["shortWrap", "twoWay", null, ["hat", "coolingPad"]],
  ],
  [
    ["bodyLong", "thickCover", "snowsuit", ["hat", "mittens", "socks"]],
    ["bodyLong", "cover", ["vest", "cottonBlanket"], ["hat", "socks"]],
    ["bodyShort", "cover", "cardigan", "hat"],
    ["bodyShort", "romper", "gauzeBlanket", "hat"],
    ["bodyMesh", "romper", null, ["hat", "coolingPad"]],
  ],
  [
    ["bodyLong", "thickCover", "cape", ["hat", "socks", "legWarmers"]],
    ["bodyLong", "cover", "thickCardigan", "socks"],
    ["bodyShort", "cover", "cardigan", "hat"],
    ["bodyShort", "romper", "gauzeBlanket", "hat"],
    ["bodyMesh", "romper", null, ["hat", "coolingPad"]],
  ],
  [
    ["bodyLong", ["warmTop", "thickPants"], "padded", ["hat", "socks"]],
    ["bodyLong", ["top", "pants"], "jacket", "socks"],
    ["bodyShort", ["top", "pants"], "vest", "hat"],
    ["bodyMesh", ["shortTop", "pants"], "cardigan", "hat"],
    [null, ["shortTop", "shorts"], null, ["hat", "coolingPad", "uvCare"]],
  ],
  [
    ["separateLong", ["warmTop", "thickPants"], "padded", ["hat", "gloves"]],
    ["separateLong", ["top", "pants"], "jacket"],
    ["separate", ["top", "pants"], null, "hat"],
    [null, ["shortTop", "shorts"], "cardigan", "hat"],
    [null, ["shortTop", "shorts"], null, ["hat", "uvCare"]],
  ],
];

const sleep: Matrix = [
  [
    ["longWrap", "thickTwoWay", "terrySleeper"],
    ["longWrap", "twoWay", "terrySleeper"],
    ["shortWrap", "twoWay", "gauzeSleeper"],
    ["longWrap", null, "thinSleeper"],
    ["longWrap", null, null],
  ],
  [
    ["bodyLong", "cover", "fleeceSleeper"],
    ["bodyLong", "cover", "terrySleeper"],
    ["bodyShort", "cover", "gauzeSleeper"],
    ["bodyShort", null, "thinSleeper"],
    ["bodyShort", null, null],
  ],
  [
    ["bodyLong", "cover", "fleeceSleeper"],
    ["bodyLong", "cover", "terrySleeper"],
    ["bodyShort", "cover", "gauzeSleeper"],
    ["bodyShort", null, "thinSleeper"],
    ["bodyShort", null, null],
  ],
  [
    ["bodyLong", "pajama", "fleeceSleeper"],
    ["bodyLong", "pajama", "terrySleeper"],
    ["bodyShort", "pajama", "gauzeSleeper"],
    [null, "lightPajama", "thinSleeper"],
    [null, "lightPajama", null],
  ],
  [
    ["separateLong", "thickPajama", null, "lightQuilt"],
    ["separate", "pajama", null, "lightQuilt"],
    [null, "pajama", null, "towelBlanket"],
    [null, "lightPajama", null, "towelBlanket"],
    [null, "lightPajama", null],
  ],
];

const matrices = { home, out, sleep };
const bands = { home: [18, 21, 24, 27], out: [10, 16, 22, 28], sleep: [18, 21, 24, 27] };

export function outfitAgeMonths(birthDate: string, now: number) {
  const today = localDateKey(now);
  const birth = new Date(birthDate + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || !Number.isFinite(+birth) || birth.toISOString().slice(0, 10) !== birthDate || birthDate > today) return null;
  const [year, month, day] = today.split("-").map(Number);
  const anniversary = Math.min(birth.getUTCDate(), new Date(Date.UTC(year, month, 0)).getUTCDate());
  return (year - birth.getUTCFullYear()) * 12 + month - 1 - birth.getUTCMonth() - Number(day < anniversary);
}

export function outfitContext(mode: OutfitMode, months: number, temperature: number) {
  if (!Number.isInteger(months) || months < 0 || months >= 36 || !Number.isFinite(temperature)) return null;
  const age = months === 0 ? 0 : months <= 3 ? 1 : months <= 6 ? 2 : months <= 11 ? 3 : 4;
  const band = bands[mode].filter((boundary) => Math.round(temperature) >= boundary).length;
  return age * 5 + band;
}

export function outfitFor(mode: OutfitMode, months: number, temperature: number) {
  const context = outfitContext(mode, months, temperature);
  if (context === null) return null;
  const choices = matrices[mode][Math.floor(context / 5)][context % 5];
  return choices.map((choice) => typeof choice === "string" ? [choice] : choice ?? []);
}

export const rainGear = ["rainCover", "umbrella", "rainCape"] as const;
export const roomTemperatureLimits = { min: 10, max: 40 };
const roomDefaults = { home: 22, sleep: 21 };
const temperatureKey = (mode: RoomMode) => `bebestat-outfit-${mode}-temperature-v1`;

export function readRoomTemperature(storage: Pick<Storage, "getItem">, mode: RoomMode) {
  try {
    const value = readDeviceStorageKey(storage, temperatureKey(mode));
    const temperature = Number(value);
    if (value !== null && Number.isInteger(temperature) && temperature >= roomTemperatureLimits.min && temperature <= roomTemperatureLimits.max) return temperature;
  } catch { /* A room estimate also works with storage disabled. */ }
  return null;
}

export function defaultRoomTemperature(mode: RoomMode) {
  return roomDefaults[mode];
}

export function saveRoomTemperature(storage: Pick<Storage, "setItem">, mode: RoomMode, temperature: number) {
  try {
    storage.setItem(temperatureKey(mode), String(temperature));
  } catch { /* The current session still reflects the selected temperature. */ }
}
