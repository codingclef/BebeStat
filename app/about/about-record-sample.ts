type SampleDay = {
  date: string;
  sleep: readonly (readonly [start: string, end: string])[];
  feed: readonly string[];
  stool: readonly string[];
  supplement: readonly string[];
};

export const morningBottle = { kind: "feed", time: "06:10", parent: "mom" } as const;
export const newBottle = { kind: "feed", time: "07:10", parent: "dad" } as const;
const nap = { kind: "sleep", time: "06:20", end: "06:45", parent: "mom" } as const;
const diaper = { kind: "stool", time: "06:55", parent: "mom" } as const;

export const morningRecords = [diaper, nap, morningBottle];
export type SampleRecord = (typeof morningRecords)[number] | typeof newBottle;

export const sampleNow = "08:20";
export const sampleToday: SampleDay = {
  date: "12/6",
  sleep: [["00:00", "05:45"], [nap.time, nap.end]],
  feed: [morningBottle.time],
  stool: [diaper.time],
  supplement: [],
};

export const priorWeek: readonly SampleDay[] = [
  {
    date: "11/30",
    sleep: [["00:00", "02:35"], ["03:05", "06:55"], ["09:15", "10:10"], ["12:50", "14:55"], ["17:30", "18:05"], ["21:10", "24:00"]],
    feed: ["02:40", "07:05", "10:40", "14:55", "18:30", "21:00"], stool: ["11:45"], supplement: [],
  },
  {
    date: "12/1",
    sleep: [["00:00", "04:10"], ["04:40", "07:20"], ["10:05", "11:55"], ["14:10", "15:00"], ["18:30", "19:00"], ["22:15", "24:00"]],
    feed: ["04:15", "07:40", "12:05", "15:20", "19:05", "22:00"], stool: ["08:35", "16:30"], supplement: ["09:20"],
  },
  {
    date: "12/2",
    sleep: [["00:00", "05:35"], ["06:05", "08:00"], ["11:00", "11:45"], ["13:30", "15:20"], ["20:35", "24:00"]],
    feed: ["05:45", "08:15", "11:55", "15:20", "17:45", "20:15"], stool: ["10:05"], supplement: [],
  },
  {
    date: "12/3",
    sleep: [["00:00", "02:40"], ["03:30", "06:15"], ["08:35", "10:00"], ["12:10", "13:00"], ["16:05", "17:50"], ["21:40", "24:00"]],
    feed: ["02:55", "06:30", "10:15", "13:45", "18:05", "21:15"], stool: [], supplement: ["11:30"],
  },
  {
    date: "12/4",
    sleep: [["00:00", "06:30"], ["09:20", "09:55"], ["12:30", "15:10"], ["19:15", "20:00"], ["22:25", "24:00"]],
    feed: ["06:40", "09:55", "12:15", "15:45", "20:10", "22:15"], stool: ["11:00", "16:45"], supplement: [],
  },
  {
    date: "12/5",
    sleep: [["00:00", "03:15"], ["03:45", "07:25"], ["10:10", "11:25"], ["14:50", "17:05"], ["20:15", "24:00"]],
    feed: ["03:20", "07:35", "11:50", "14:10", "17:10", "20:00"], stool: ["13:10"], supplement: ["08:50"],
  },
];
