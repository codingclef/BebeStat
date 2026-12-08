import { legacyDeviceStorageKey, readDeviceStorageKey } from "./device-storage-keys";
import { outfitContext, outfitModes, type GarmentId, type OutfitMode } from "./outfits";
import { TOKYO_DAY_MS, tokyoDayStart } from "./time";

export const outfitResponses = ["hot", "okay", "cold"] as const;
export type OutfitResponse = typeof outfitResponses[number];
export type OutfitDirection = "lighter" | "warmer";
type Observation = { day: number; context: number | null; response: OutfitResponse };
type Adjustment = { context: number; direction: OutfitDirection };
type Scene = { recent: Observation[]; adjustment?: Adjustment };
export type OutfitFeedback = Partial<Record<OutfitMode, Scene>>;

const prefix = (scope: string) => `bebestat-outfit-feedback-v1:${encodeURIComponent(scope)}:`;
export const outfitFeedbackKey = (scope: string, babyId: string) => `${prefix(scope)}${encodeURIComponent(babyId)}`;

export function clearOutfitFeedback(storage: Pick<Storage, "length" | "key" | "removeItem">, scope: string) {
  const scopePrefix = prefix(scope);
  const previousScopePrefix = legacyDeviceStorageKey(scopePrefix);
  for (let index = storage.length - 1; index >= 0; index--) {
    const key = storage.key(index);
    if (key?.startsWith(scopePrefix) || key?.startsWith(previousScopePrefix)) storage.removeItem(key);
  }
}

function isContext(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 25;
}

function recentObservations(entries: Observation[], now: number) {
  const today = tokyoDayStart(now);
  return [...new Map(entries.filter((entry) => entry && Number.isInteger(entry.day) && entry.day === tokyoDayStart(entry.day)
    && entry.day <= today && entry.day >= today - 6 * TOKYO_DAY_MS && (entry.context === null || isContext(entry.context))
    && outfitResponses.includes(entry.response)).map((entry) => [entry.day, entry])).values()]
    .sort((left, right) => right.day - left.day).slice(0, 5);
}

export function readOutfitFeedback(storage: Pick<Storage, "getItem">, key: string, now: number): OutfitFeedback {
  const raw = readDeviceStorageKey(storage, key);
  if (!raw || raw.length > 4_096) return {};
  try {
    const saved: OutfitFeedback | null = JSON.parse(raw);
    const feedback: OutfitFeedback = {};
    for (const mode of outfitModes) {
      const scene = saved?.[mode];
      if (!scene) continue;
      const recent = Array.isArray(scene.recent) ? recentObservations(scene.recent, now) : [];
      const adjustment = scene.adjustment;
      if (isContext(adjustment?.context) && (adjustment.direction === "lighter" || adjustment.direction === "warmer")) {
        feedback[mode] = { recent, adjustment };
      } else if (recent.length) feedback[mode] = { recent };
    }
    return feedback;
  } catch {
    return {};
  }
}

export function saveOutfitResponse(feedback: OutfitFeedback, mode: OutfitMode, now: number, context: number | null, response: OutfitResponse): OutfitFeedback {
  const scene = feedback[mode];
  const recent = recentObservations([...(scene?.recent ?? []), { day: tokyoDayStart(now), context, response }], now);
  return { ...feedback, [mode]: { ...scene, recent } };
}

export function outfitResponseToday(scene: Scene | undefined, now: number) {
  return scene?.recent.find((entry) => entry.day === tokyoDayStart(now))?.response;
}

export function outfitSuggestion(scene: Scene | undefined, context: number | null, now: number): OutfitDirection | undefined {
  if (!scene || scene.adjustment || context === null) return undefined;
  const matching = recentObservations(scene.recent, now).filter((entry) => entry.context === context);
  if (matching.filter((entry) => entry.response === "hot").length >= 3) return "lighter";
  if (matching.filter((entry) => entry.response === "cold").length >= 3) return "warmer";
  return undefined;
}

export function adjustmentContext(mode: OutfitMode, months: number, temperature: number) {
  const degrees = Math.round(temperature);
  const [minimumAge, low, high] = mode === "home" ? [4, 18, 23] : mode === "out" ? [4, 10, 21] : [12, 21, 23];
  return months >= minimumAge && degrees >= low && degrees <= high ? outfitContext(mode, months, temperature) : null;
}

const homePairs = [["bodyShort", "bodyLong"], ["separate", "separateLong"], ["shortTop", "top"]] as const;
const outerLayers: readonly GarmentId[] = ["vest", "cardigan", "thickCardigan", "jacket"];
type Pieces = readonly (readonly GarmentId[])[];

export function adjustOutfit(items: Pieces, mode: OutfitMode, direction: OutfitDirection): Pieces | undefined {
  // Each alternative replaces one garment in the base outfit.
  const lighter = direction === "lighter";
  if (mode === "out") {
    if (items[2]?.length !== 1) return undefined;
    const index = outerLayers.indexOf(items[2][0]);
    const replacement = index >= 0 ? outerLayers[index + (lighter ? -1 : 1)] : undefined;
    return replacement ? items.map((pieces, slot) => slot === 2 ? [replacement] : pieces) : undefined;
  }
  if (mode === "sleep") {
    return items[1]?.[0] === "pajama" ? items.map((pieces, slot) => slot === 1 ? [lighter ? "lightPajama" : "thickPajama"] : pieces) : undefined;
  }
  for (const pair of homePairs) {
    const [from, to] = lighter ? [pair[1], pair[0]] : pair;
    const match = items.findIndex((pieces, slot) => slot < 2 && pieces.includes(from));
    if (match >= 0) return items.map((pieces, slot) => slot === match ? pieces.map((piece) => piece === from ? to : piece) : pieces);
  }
  return undefined;
}
