import type { Baby, Locale } from "./domain";

export type DevelopmentGuideCategory = "CONNECTION" | "SENSES" | "MOVEMENT" | "PLAY";
export type DevelopmentStageId = "NEWBORN" | "ONE_TO_THREE" | "THREE_TO_SIX" | "SIX_TO_NINE" | "NINE_TO_TWELVE";

type LocalizedGuideCopy = {
  title: string;
  summary: string;
  steps: string[];
  safetyNotes: string[];
};

export type DevelopmentGuide = {
  id: string;
  stageId: DevelopmentStageId;
  category: DevelopmentGuideCategory;
  featured: boolean;
  sourceIds: string[];
  contentVersion: string;
  sourceCheckedAt: string;
  nextReviewAt: string;
  adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM";
  copy: Record<Locale, LocalizedGuideCopy>;
};

export type DevelopmentGuideSource = {
  id: string;
  organization: string;
  title: Record<Locale, string>;
  url: string;
  sourceUpdatedAt: string | null;
};

export type DevelopmentStage = {
  id: DevelopmentStageId;
  ageFromDays: number;
  ageToDays: number;
  label: Record<Locale, string>;
};

export const DEVELOPMENT_CONTENT_VERSION = "2026.08.29-1";

export const DEVELOPMENT_STAGES: DevelopmentStage[] = [
  { id: "NEWBORN", ageFromDays: 0, ageToDays: 27, label: { ko: "신생아 · 0~4주", ja: "新生児・0〜4週" } },
  { id: "ONE_TO_THREE", ageFromDays: 28, ageToDays: 90, label: { ko: "생후 1~3개월", ja: "生後1〜3か月" } },
  { id: "THREE_TO_SIX", ageFromDays: 91, ageToDays: 181, label: { ko: "생후 3~6개월", ja: "生後3〜6か月" } },
  { id: "SIX_TO_NINE", ageFromDays: 182, ageToDays: 273, label: { ko: "생후 6~9개월", ja: "生後6〜9か月" } },
  { id: "NINE_TO_TWELVE", ageFromDays: 274, ageToDays: 365, label: { ko: "생후 9~12개월", ja: "生後9〜12か月" } },
];

export const DEVELOPMENT_SOURCES: DevelopmentGuideSource[] = [
  {
    id: "cfa-newborn-2025",
    organization: "こども家庭庁",
    title: { ko: "신생아(생후 약 4주까지의 아기)", ja: "新生児（生後約4週間までの赤ちゃん）" },
    url: "https://mchbook.cfa.go.jp/pdf/item_1_2.pdf",
    sourceUpdatedAt: "2025-12-23",
  },
  {
    id: "cfa-childcare-2025",
    organization: "こども家庭庁",
    title: { ko: "육아 안내", ja: "育児のしおり" },
    url: "https://mchbook.cfa.go.jp/pdf/item_1_3.pdf",
    sourceUpdatedAt: "2025-12-23",
  },
  {
    id: "isarang-one-to-three",
    organization: "임신육아종합포털 아이사랑",
    title: { ko: "1~3개월 성장발달과 상호작용", ja: "韓国の1〜3か月の成長と関わり方" },
    url: "https://www.childcare.go.kr/?menuno=425",
    sourceUpdatedAt: null,
  },
  {
    id: "aap-first-year-activity-2025",
    organization: "American Academy of Pediatrics",
    title: { ko: "첫해의 움직임과 놀이", ja: "生後1年間の運動とあそび" },
    url: "https://www.healthychildren.org/English/ages-stages/baby/Pages/How-Active-is-Your-Baby.aspx",
    sourceUpdatedAt: null,
  },
  {
    id: "aap-tummy-time-2023",
    organization: "American Academy of Pediatrics",
    title: { ko: "잠은 바로, 놀이는 엎드려", ja: "あおむけで眠り、うつぶせで遊ぶ" },
    url: "https://www.healthychildren.org/English/ages-stages/baby/sleep/Pages/Back-to-Sleep-Tummy-to-Play.aspx",
    sourceUpdatedAt: "2023-07-25",
  },
];

export const DEVELOPMENT_GUIDES: DevelopmentGuide[] = [
  {
    id: "newborn-close-face-and-voice",
    stageId: "NEWBORN",
    category: "CONNECTION",
    featured: true,
    sourceIds: ["cfa-newborn-2025", "aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-08-29",
    nextReviewAt: "2027-02-28",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "가까이서 얼굴을 보며 말 걸기",
        summary: "아기가 편안하게 깨어 있을 때 가까이 안고 이름을 부르거나 천천히 말을 건네보세요.",
        steps: ["수유나 기저귀 교환 뒤 아기가 편안한 순간을 골라요.", "얼굴을 가까이 보여주고 짧은 문장으로 천천히 말해요.", "시선을 돌리거나 보채면 쉬었다가 다음에 다시 해요."],
        safetyNotes: ["반응을 보려고 아기를 흔들거나 억지로 깨우지 마세요."],
      },
      ja: {
        title: "近くで顔を見せて話しかける",
        summary: "赤ちゃんが穏やかに起きている時、近くで抱き、名前を呼んだりゆっくり話しかけてみましょう。",
        steps: ["授乳やおむつ替えの後など、落ち着いている時を選びます。", "顔を近くで見せ、短い言葉でゆっくり話します。", "目をそらしたり、ぐずったりしたら休み、また別の時に試します。"],
        safetyNotes: ["反応を促すために、赤ちゃんを揺さぶったり無理に起こしたりしないでください。"],
      },
    },
  },
  {
    id: "newborn-chest-tummy-time",
    stageId: "NEWBORN",
    category: "MOVEMENT",
    featured: false,
    sourceIds: ["cfa-newborn-2025", "aap-tummy-time-2023"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-08-29",
    nextReviewAt: "2027-02-28",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "가슴 위에서 아주 짧게 엎드려 보기",
        summary: "보호자가 완전히 깨어 있는 동안 기대어 앉아, 아기를 가슴 위에 엎드려 안아보는 것부터 시작할 수 있어요.",
        steps: ["보호자가 졸리지 않은 상태에서 안정적으로 기대어 앉아요.", "아기의 머리와 몸을 받치고 가슴 위에 엎드린 자세로 안아요.", "처음에는 짧게 시도하고 아기가 힘들어하면 바로 편한 자세로 돌려요."],
        safetyNotes: ["아기와 보호자 모두 깨어 있고, 보호자가 계속 지켜볼 때만 해요.", "잠들면 단단하고 평평한 아기 전용 잠자리에 바로 눕혀 재워요.", "이른둥이, 역류 질환 또는 특별한 건강상황이 있으면 먼저 담당 의료진과 상의해요."],
      },
      ja: {
        title: "胸の上でごく短いうつぶせ遊び",
        summary: "保護者がしっかり起きている時、体を安定させて座り、胸の上でうつぶせに抱くことから始められます。",
        steps: ["眠気がなく、体を安定させて座れる時に行います。", "頭と体を支え、胸の上でうつぶせになるように抱きます。", "最初は短く試し、つらそうならすぐ楽な姿勢に戻します。"],
        safetyNotes: ["赤ちゃんも保護者も起きていて、必ず見守れる時だけ行います。", "眠ったら、硬く平らな赤ちゃん専用の寝床へ移し、あおむけで寝かせます。", "早産、逆流症、特別な健康上の配慮がある場合は、先に担当医へ相談してください。"],
      },
    },
  },
  {
    id: "one-to-three-sound-turn-taking",
    stageId: "ONE_TO_THREE",
    category: "CONNECTION",
    featured: true,
    sourceIds: ["cfa-childcare-2025", "isarang-one-to-three", "aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-08-29",
    nextReviewAt: "2027-02-28",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "아기 소리에 답해보기",
        summary: "아기가 내는 소리를 따라 하거나 잠시 기다렸다 답하면서 짧은 대화를 주고받아 보세요.",
        steps: ["아기가 소리를 내면 얼굴을 보며 같은 소리로 답해요.", "잠깐 기다려 아기가 다시 소리 낼 틈을 줘요.", "미소나 표정도 천천히 따라 해봐요."],
        safetyNotes: ["아기가 피곤해하거나 고개를 돌리면 놀이를 멈추고 쉬게 해요."],
      },
      ja: {
        title: "赤ちゃんの声に返事をする",
        summary: "赤ちゃんの声をまねたり、少し待ってから返したりして、短いやり取りを楽しんでみましょう。",
        steps: ["声を出したら、顔を見ながら同じような声で返します。", "少し待ち、赤ちゃんがまた声を出す間を作ります。", "笑顔や表情もゆっくりまねしてみます。"],
        safetyNotes: ["疲れた様子や顔をそむける様子があれば、遊びをやめて休ませます。"],
      },
    },
  },
  {
    id: "one-to-three-floor-tummy-time",
    stageId: "ONE_TO_THREE",
    category: "MOVEMENT",
    featured: false,
    sourceIds: ["aap-tummy-time-2023", "cfa-newborn-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-08-29",
    nextReviewAt: "2027-02-28",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "깨어 있을 때 엎드려 놀기",
        summary: "단단하고 안전한 바닥에서 짧게 시작하고, 아기가 익숙해지는 만큼 나누어 늘려보세요.",
        steps: ["보호자가 바닥에 함께 엎드려 얼굴을 보여줘요.", "처음에는 하루 2~3번, 한 번에 3~5분처럼 짧게 시작할 수 있어요.", "아기가 힘들어하면 더 짧게 나누고 천천히 늘려요."],
        safetyNotes: ["아기가 깨어 있고 보호자가 계속 지켜볼 때만 해요.", "수면은 항상 단단하고 평평한 잠자리에서 바로 눕혀 시작해요.", "이른둥이, 역류 질환 또는 특별한 건강상황이 있으면 담당 의료진과 상의해요."],
      },
      ja: {
        title: "起きている時のうつぶせ遊び",
        summary: "硬く安全な床で短く始め、慣れてきたら一日の中で少しずつ増やしてみましょう。",
        steps: ["保護者も床に伏せ、赤ちゃんに顔を見せます。", "最初は1日2〜3回、1回3〜5分ほどの短い時間から始められます。", "つらそうならさらに短く分け、少しずつ増やします。"],
        safetyNotes: ["赤ちゃんが起きていて、保護者がずっと見守れる時だけ行います。", "睡眠は必ず、硬く平らな寝床であおむけから始めます。", "早産、逆流症、特別な健康上の配慮がある場合は担当医へ相談してください。"],
      },
    },
  },
  {
    id: "three-to-six-book-and-talk",
    stageId: "THREE_TO_SIX",
    category: "SENSES",
    featured: true,
    sourceIds: ["cfa-childcare-2025", "aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-08-29",
    nextReviewAt: "2027-02-28",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "그림을 함께 보며 이야기하기",
        summary: "천이나 보드북의 선명한 그림을 함께 보고, 보이는 것을 짧은 말로 들려주세요.",
        steps: ["아기가 보기 편한 거리에 책이나 그림을 보여줘요.", "그림을 천천히 가리키며 짧게 이야기해요.", "아기가 손을 뻗으면 만져볼 시간을 줘요."],
        safetyNotes: ["찢어져 입에 들어갈 수 있는 종이나 작은 부품이 있는 책은 피해주세요."],
      },
      ja: {
        title: "絵を一緒に見ながら話す",
        summary: "布絵本やボードブックのはっきりした絵を一緒に見て、見えるものを短い言葉で伝えてみましょう。",
        steps: ["見やすい距離で本や絵を見せます。", "絵をゆっくり指しながら短く話します。", "手を伸ばしたら、触れる時間を作ります。"],
        safetyNotes: ["破れて口に入る紙や、小さな部品のある本は避けてください。"],
      },
    },
  },
  {
    id: "three-to-six-safe-reaching",
    stageId: "THREE_TO_SIX",
    category: "MOVEMENT",
    featured: false,
    sourceIds: ["aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-08-29",
    nextReviewAt: "2027-02-28",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "안전한 물건에 손 뻗어보기",
        summary: "잡기 쉬운 장난감을 가까이에 두고 아기가 보고, 손을 뻗고, 만져볼 시간을 주세요.",
        steps: ["깨끗하고 가벼운 장난감을 손이 닿을 듯한 곳에 보여줘요.", "바로 손에 쥐여주기보다 스스로 손을 뻗을 시간을 줘요.", "잡았다면 소리와 표정으로 함께 반응해요."],
        safetyNotes: ["삼킬 수 있는 작은 물건, 긴 끈, 날카롭거나 깨질 수 있는 물건은 사용하지 마세요."],
      },
      ja: {
        title: "安全な物へ手を伸ばす",
        summary: "持ちやすいおもちゃを近くに置き、見て、手を伸ばし、触れる時間を作ってみましょう。",
        steps: ["清潔で軽いおもちゃを、手が届きそうな位置に見せます。", "すぐ握らせず、自分から手を伸ばす時間を待ちます。", "つかめたら、声や表情で一緒に反応します。"],
        safetyNotes: ["飲み込める小さな物、長いひも、鋭い物や壊れやすい物は使わないでください。"],
      },
    },
  },
  {
    id: "six-to-nine-floor-exploration",
    stageId: "SIX_TO_NINE",
    category: "PLAY",
    featured: true,
    sourceIds: ["aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-08-29",
    nextReviewAt: "2027-02-28",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "바닥에서 원하는 물건 찾아가기",
        summary: "안전한 바닥에 관심 있는 장난감을 두고 몸을 돌리거나 손을 뻗어 다가가도록 기다려보세요.",
        steps: ["주변 위험물을 치운 바닥에 아기를 내려놓아요.", "좋아하는 장난감을 조금 떨어진 곳에 놓아요.", "움직이는 방법을 대신 정해주지 말고 충분히 기다려요."],
        safetyNotes: ["계단, 모서리, 전선, 작은 물건을 먼저 치우고 곁에서 지켜봐 주세요."],
      },
      ja: {
        title: "床で気になる物へ近づく",
        summary: "安全な床に気になるおもちゃを置き、体を向けたり手を伸ばしたりするのを待ってみましょう。",
        steps: ["周囲の危険物を片づけた床に赤ちゃんを下ろします。", "好きなおもちゃを少し離れた所に置きます。", "動き方を決めつけず、十分に待ちます。"],
        safetyNotes: ["階段、角、コード、小さな物を先に片づけ、そばで見守ってください。"],
      },
    },
  },
  {
    id: "six-to-nine-sound-imitation",
    stageId: "SIX_TO_NINE",
    category: "CONNECTION",
    featured: false,
    sourceIds: ["cfa-childcare-2025", "aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-08-29",
    nextReviewAt: "2027-02-28",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "소리와 표정을 주고받기",
        summary: "아기의 옹알이나 표정을 따라 하고, 익숙한 노래에 아기 이름을 넣어 불러보세요.",
        steps: ["아기가 내는 소리를 비슷하게 따라 해요.", "잠깐 기다렸다 다른 소리나 표정으로 답해요.", "익숙한 노래를 천천히 함께 불러요."],
        safetyNotes: ["큰 소리를 갑자기 가까이에서 들려주지 마세요."],
      },
      ja: {
        title: "声と表情をやり取りする",
        summary: "喃語や表情をまねし、いつもの歌に赤ちゃんの名前を入れて歌ってみましょう。",
        steps: ["赤ちゃんの声を似た音でまねします。", "少し待ち、別の声や表情で返します。", "親しんだ歌をゆっくり一緒に歌います。"],
        safetyNotes: ["大きな音を突然、耳の近くで聞かせないでください。"],
      },
    },
  },
  {
    id: "nine-to-twelve-roll-the-ball",
    stageId: "NINE_TO_TWELVE",
    category: "PLAY",
    featured: true,
    sourceIds: ["aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-08-29",
    nextReviewAt: "2027-02-28",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "공을 천천히 주고받기",
        summary: "서로 마주 보고 앉아 부드러운 공을 천천히 굴려 주고받아 보세요.",
        steps: ["아기가 안정적으로 앉을 수 있게 가까이에서 도와줘요.", "크고 부드러운 공을 천천히 굴려 보내요.", "아기가 밀거나 굴리면 다시 돌려보내며 기다려요."],
        safetyNotes: ["아기가 혼자 안정적으로 앉지 못하면 몸을 받치고, 넘어질 수 있는 단단한 물건은 치워주세요."],
      },
      ja: {
        title: "ボールをゆっくり転がし合う",
        summary: "向かい合って座り、やわらかいボールをゆっくり転がし合ってみましょう。",
        steps: ["安定して座れるよう、近くで支えます。", "大きくやわらかいボールをゆっくり転がします。", "押したり転がしたりしたら、また返して待ちます。"],
        safetyNotes: ["まだ一人で安定して座れない場合は体を支え、倒れた時に当たる硬い物を片づけてください。"],
      },
    },
  },
  {
    id: "nine-to-twelve-find-the-toy",
    stageId: "NINE_TO_TWELVE",
    category: "SENSES",
    featured: false,
    sourceIds: ["aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-08-29",
    nextReviewAt: "2027-02-28",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "반쯤 숨긴 장난감 찾기",
        summary: "익숙한 장난감 일부가 보이도록 천 아래에 숨기고 어디 있는지 함께 찾아보세요.",
        steps: ["아기가 좋아하는 장난감을 보여줘요.", "얇은 천 아래에 일부만 보이게 가려요.", "찾을 시간을 주고 발견하면 함께 반응해요."],
        safetyNotes: ["천을 얼굴에 씌우지 말고, 보호자가 계속 곁에서 지켜봐 주세요."],
      },
      ja: {
        title: "少し隠したおもちゃを探す",
        summary: "いつものおもちゃが少し見えるよう布の下に隠し、一緒に探してみましょう。",
        steps: ["好きなおもちゃを見せます。", "薄い布の下から一部が見えるように隠します。", "探す時間を待ち、見つけたら一緒に反応します。"],
        safetyNotes: ["布を顔にかけず、保護者がずっとそばで見守ってください。"],
      },
    },
  },
];

export function babyCalendarAgeDays(baby: Baby, now: number | Date = new Date()) {
  const current = now instanceof Date ? now : new Date(now);
  const [year, month, day] = baby.birthDate.split("-").map(Number);
  const birthDay = Date.UTC(year, month - 1, day);
  const currentDay = Date.UTC(current.getFullYear(), current.getMonth(), current.getDate());
  return Math.max(0, Math.floor((currentDay - birthDay) / 86_400_000));
}

export function developmentStageForAge(ageDays: number) {
  return DEVELOPMENT_STAGES.find((stage) => ageDays >= stage.ageFromDays && ageDays <= stage.ageToDays) ?? null;
}

export function developmentGuidesForStage(stageId: DevelopmentStageId) {
  return DEVELOPMENT_GUIDES.filter((guide) => guide.stageId === stageId);
}

export function featuredDevelopmentGuide(baby: Baby, now: number | Date = new Date()) {
  const stage = developmentStageForAge(babyCalendarAgeDays(baby, now));
  if (!stage) return null;
  return DEVELOPMENT_GUIDES.find((guide) => guide.stageId === stage.id && guide.featured) ?? null;
}

export function developmentSource(sourceId: string) {
  return DEVELOPMENT_SOURCES.find((source) => source.id === sourceId) ?? null;
}
