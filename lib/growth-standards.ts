import type { Baby, BabySex } from "./domain";

export type GrowthMetric = "WEIGHT" | "HEIGHT";

export type WhoReferenceBand = {
  ageMonths: number;
  p3: number;
  p50: number;
  p97: number;
};

/** WHO Child Growth Standards (2006) use 30.4375 days per month (365.25 / 12). */
export const WHO_MONTH_MS = 30.4375 * 86_400_000;
export const WHO_MAX_MONTHS = 24;

type MonthlyRow = readonly [p3: number, p50: number, p97: number];

/**
 * WHO 2006 Child Growth Standards, 0–24 months.
 * Weight-for-age values are stored in grams (g).
 * Length-for-age values are stored in millimeters (mm).
 */
const WHO_WEIGHT_BOYS_G: readonly MonthlyRow[] = [
  [2500, 3346, 4340],
  [3420, 4471, 5720],
  [4370, 5568, 7040],
  [5080, 6376, 7940],
  [5640, 7002, 8640],
  [6080, 7511, 9220],
  [6440, 7934, 9700],
  [6750, 8297, 10130],
  [7010, 8615, 10510],
  [7240, 8901, 10860],
  [7460, 9164, 11180],
  [7660, 9412, 11490],
  [7850, 9648, 11790],
  [8030, 9875, 12080],
  [8210, 10095, 12360],
  [8380, 10309, 12640],
  [8550, 10518, 12910],
  [8720, 10725, 13180],
  [8880, 10930, 13450],
  [9040, 11134, 13720],
  [9200, 11338, 13990],
  [9360, 11541, 14250],
  [9520, 11744, 14520],
  [9670, 11947, 14790],
  [9820, 12152, 15060],
];

const WHO_WEIGHT_GIRLS_G: readonly MonthlyRow[] = [
  [2420, 3232, 4180],
  [3190, 4187, 5390],
  [3980, 5128, 6540],
  [4580, 5846, 7440],
  [5060, 6424, 8160],
  [5460, 6899, 8760],
  [5790, 7297, 9260],
  [6080, 7642, 9700],
  [6330, 7949, 10100],
  [6560, 8225, 10460],
  [6770, 8480, 10790],
  [6970, 8719, 11100],
  [7150, 8948, 11410],
  [7330, 9170, 11700],
  [7510, 9387, 11990],
  [7680, 9601, 12280],
  [7850, 9812, 12560],
  [8020, 10023, 12840],
  [8190, 10232, 13120],
  [8360, 10440, 13400],
  [8530, 10648, 13680],
  [8700, 10855, 13960],
  [8860, 11061, 14240],
  [9030, 11268, 14520],
  [9190, 11478, 14800],
];

const WHO_LENGTH_BOYS_MM: readonly MonthlyRow[] = [
  [463, 499, 534],
  [511, 547, 584],
  [547, 584, 622],
  [576, 614, 653],
  [600, 639, 678],
  [619, 659, 699],
  [636, 676, 716],
  [651, 692, 732],
  [665, 706, 747],
  [677, 720, 762],
  [690, 733, 776],
  [702, 745, 789],
  [713, 757, 802],
  [724, 769, 815],
  [734, 780, 827],
  [744, 791, 839],
  [754, 802, 851],
  [763, 812, 862],
  [772, 823, 873],
  [781, 832, 884],
  [789, 842, 895],
  [797, 851, 905],
  [805, 860, 916],
  [813, 869, 926],
  [821, 878, 936],
];

const WHO_LENGTH_GIRLS_MM: readonly MonthlyRow[] = [
  [456, 491, 527],
  [500, 537, 574],
  [532, 571, 609],
  [558, 598, 638],
  [580, 621, 662],
  [599, 640, 682],
  [615, 657, 700],
  [629, 673, 716],
  [643, 687, 732],
  [656, 701, 747],
  [668, 715, 761],
  [680, 728, 775],
  [692, 740, 789],
  [703, 752, 802],
  [713, 764, 814],
  [724, 775, 827],
  [733, 786, 839],
  [743, 797, 850],
  [752, 807, 862],
  [762, 817, 873],
  [770, 827, 884],
  [779, 837, 894],
  [787, 846, 905],
  [796, 855, 915],
  [803, 864, 925],
];

function rowAtIntegerMonth(metric: GrowthMetric, sex: BabySex | null | undefined, month: number): MonthlyRow {
  const boys = metric === "WEIGHT" ? WHO_WEIGHT_BOYS_G : WHO_LENGTH_BOYS_MM;
  const girls = metric === "WEIGHT" ? WHO_WEIGHT_GIRLS_G : WHO_LENGTH_GIRLS_MM;
  if (sex === "MALE") return boys[month];
  if (sex === "FEMALE") return girls[month];
  const boy = boys[month];
  const girl = girls[month];
  return [
    Math.min(boy[0], girl[0]),
    Math.round((boy[1] + girl[1]) / 2),
    Math.max(boy[2], girl[2]),
  ];
}

export function babyBirthTimestamp(baby: Pick<Baby, "birthDate" | "birthTime">): number {
  const time = baby.birthTime && /^\d{2}:\d{2}$/.test(baby.birthTime) ? `${baby.birthTime}:00` : "00:00:00";
  const parsed = Date.parse(`${baby.birthDate}T${time}+09:00`);
  if (Number.isFinite(parsed)) return parsed;
  return Date.parse(`${baby.birthDate}T00:00:00+09:00`);
}

export function ageMonthsAtTimestamp(baby: Pick<Baby, "birthDate" | "birthTime">, timestamp: number): number {
  const birth = babyBirthTimestamp(baby);
  if (!Number.isFinite(birth) || !Number.isFinite(timestamp)) return NaN;
  return (timestamp - birth) / WHO_MONTH_MS;
}

export function whoReferenceAtMonth(
  metric: GrowthMetric,
  sex: BabySex | null | undefined,
  ageMonths: number,
): WhoReferenceBand | null {
  if (!Number.isFinite(ageMonths) || ageMonths < 0 || ageMonths > WHO_MAX_MONTHS) return null;
  const lower = Math.floor(ageMonths);
  const upper = Math.min(WHO_MAX_MONTHS, Math.ceil(ageMonths));
  const start = rowAtIntegerMonth(metric, sex, lower);
  if (lower === upper) {
    return { ageMonths, p3: start[0], p50: start[1], p97: start[2] };
  }
  const end = rowAtIntegerMonth(metric, sex, upper);
  const ratio = ageMonths - lower;
  return {
    ageMonths,
    p3: Math.round(start[0] + (end[0] - start[0]) * ratio),
    p50: Math.round(start[1] + (end[1] - start[1]) * ratio),
    p97: Math.round(start[2] + (end[2] - start[2]) * ratio),
  };
}

export function whoReferenceCurve(
  metric: GrowthMetric,
  sex: BabySex | null | undefined,
  minMonth: number,
  maxMonth: number,
): WhoReferenceBand[] {
  if (!Number.isFinite(minMonth) || !Number.isFinite(maxMonth)) return [];
  const start = Math.max(0, minMonth);
  const end = Math.min(WHO_MAX_MONTHS, maxMonth);
  if (end < start || start > WHO_MAX_MONTHS || end < 0) return [];

  const points: number[] = [start];
  const firstInt = Math.ceil(start);
  const lastInt = Math.floor(end);
  for (let m = firstInt; m <= lastInt; m += 1) {
    if (m > start && m < end) points.push(m);
  }
  if (end > start) points.push(end);

  return points.flatMap((month) => {
    const band = whoReferenceAtMonth(metric, sex, month);
    return band ? [band] : [];
  });
}
