type Night = { id: string; startDate: string; start: string; endDate: string; end: string };
type SolidFood = { time: string; example: "rice" | "pumpkin" };
type SampleDay = {
  date: string;
  naps: readonly (readonly [start: string, end: string])[];
  feed: readonly string[];
  stool: readonly string[];
  supplement: readonly string[];
  solidFood?: readonly SolidFood[];
};

export type QuickAddId = "bottle" | "urine" | "nap";

export type SampleRecord =
  | { id: string; kind: "feed"; time: string; parent: "mom" | "dad" }
  | { id: string; kind: "sleep"; time: string; end: string; parent: "mom" | "dad" }
  | { id: string; kind: "stool"; time: string; parent: "mom" | "dad" }
  | { id: string; kind: "urine"; time: string; parent: "mom" | "dad" };

export const morningBottle: SampleRecord = { id: "base-feed", kind: "feed", time: "06:10", parent: "mom" };
export const newBottle: SampleRecord = { id: "bottle", kind: "feed", time: "07:10", parent: "dad" };
export const newUrine: SampleRecord = { id: "urine", kind: "urine", time: "07:35", parent: "mom" };
export const newNap: Extract<SampleRecord, { kind: "sleep" }> = { id: "nap", kind: "sleep", time: "07:50", end: "08:10", parent: "dad" };

const nap: Extract<SampleRecord, { kind: "sleep" }> = { id: "base-sleep", kind: "sleep", time: "06:20", end: "06:45", parent: "mom" };
const diaper: SampleRecord = { id: "base-stool", kind: "stool", time: "06:55", parent: "mom" };

export const morningRecords: readonly SampleRecord[] = [diaper, nap, morningBottle];

export const quickAddRecords: Record<QuickAddId, SampleRecord> = {
  bottle: newBottle,
  urine: newUrine,
  nap: newNap,
};

export const sampleNow = "08:20";
export const sampleLastWake = nap.end;
export const sampleToday: SampleDay = {
  date: "12/6",
  naps: [[nap.time, nap.end]],
  feed: ["02:35", morningBottle.time],
  stool: [diaper.time],
  supplement: [],
};

export const priorWeek: readonly SampleDay[] = [
  {
    date: "11/30",
    naps: [["09:15", "10:10"], ["12:50", "14:55"], ["17:30", "18:05"]],
    feed: ["02:40", "07:05", "10:40", "14:55", "18:30", "21:00"], stool: ["11:45"], supplement: [],
  },
  {
    date: "12/1",
    naps: [["10:05", "11:55"], ["14:10", "15:00"], ["18:30", "19:00"]],
    feed: ["04:15", "07:40", "12:05", "15:20", "19:05", "22:00"], stool: ["09:20", "16:30"], supplement: ["09:20"],
  },
  {
    date: "12/2",
    naps: [["11:00", "11:45"], ["13:30", "15:20"]],
    feed: ["05:45", "08:15", "11:55", "15:20", "17:45", "20:15"], stool: ["10:30"], supplement: [],
    solidFood: [{ time: "09:10", example: "rice" }],
  },
  {
    date: "12/3",
    naps: [["08:35", "10:00"], ["12:10", "13:00"], ["16:05", "17:50"]],
    feed: ["02:55", "06:30", "10:15", "13:45", "18:05", "21:15"], stool: [], supplement: ["11:30"],
  },
  {
    date: "12/4",
    naps: [["09:20", "09:55"], ["12:30", "15:10"], ["19:15", "20:00"]],
    feed: ["03:10", "06:40", "09:55", "12:15", "15:45", "20:10", "22:15"], stool: ["08:00", "16:45"], supplement: [],
    solidFood: [{ time: "11:40", example: "pumpkin" }],
  },
  {
    date: "12/5",
    naps: [["10:10", "11:25"], ["14:50", "17:05"]],
    feed: ["03:20", "07:35", "11:50", "14:10", "17:10", "20:00"], stool: ["08:50", "13:10"], supplement: ["08:50"],
  },
];

// One sample per overnight sleep. Only its drawing is clipped to calendar days.
export const nights: readonly Night[] = [
  { id: "night0", startDate: "11/29", start: "21:35", endDate: "11/30", end: "06:55" },
  { id: "night1", startDate: "11/30", start: "21:10", endDate: "12/1", end: "07:20" },
  { id: "night2", startDate: "12/1", start: "22:15", endDate: "12/2", end: "08:00" },
  { id: "night3", startDate: "12/2", start: "20:35", endDate: "12/3", end: "06:15" },
  { id: "night4", startDate: "12/3", start: "21:40", endDate: "12/4", end: "06:30" },
  { id: "night5", startDate: "12/4", start: "22:25", endDate: "12/5", end: "07:25" },
  { id: "night6", startDate: "12/5", start: "20:15", endDate: "12/6", end: "05:45" },
];

export type SampleGrowthPoint = {
  ageMonths: number;
  weightG: number;
  heightMm: number;
};

export const sampleGrowthPoints: readonly SampleGrowthPoint[] = [
  { ageMonths: 0, weightG: 3280, heightMm: 496 },
  { ageMonths: 1, weightG: 4420, heightMm: 545 },
  { ageMonths: 2, weightG: 5480, heightMm: 582 },
  { ageMonths: 3, weightG: 6350, heightMm: 612 },
  { ageMonths: 4, weightG: 6980, heightMm: 637 },
  { ageMonths: 5, weightG: 7450, heightMm: 658 },
];

export const SAMPLE_GROWTH_MAX_MONTH = 6;
