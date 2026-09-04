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

export const DEVELOPMENT_CONTENT_VERSION = "2026.09.04-1";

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
  {
    id: "aap-power-of-play",
    organization: "American Academy of Pediatrics",
    title: { ko: "놀이가 아이의 성장을 돕는 방법", ja: "遊びが子どもの成長を支える方法" },
    url: "https://www.healthychildren.org/English/family-life/power-of-play/Pages/the-power-of-play-how-fun-and-games-help-children-thrive.aspx",
    sourceUpdatedAt: null,
  },
  {
    id: "aap-share-books-2024",
    organization: "American Academy of Pediatrics",
    title: { ko: "아기와 그림책을 함께 보는 방법", ja: "赤ちゃんと絵本を楽しむ方法" },
    url: "https://www.healthychildren.org/English/ages-stages/baby/Pages/how-to-share-books-with-your-baby.aspx",
    sourceUpdatedAt: "2024-09-29",
  },
  {
    id: "cdc-one-year-2026",
    organization: "Centers for Disease Control and Prevention",
    title: { ko: "생후 1년 무렵의 놀이·학습 활동", ja: "1歳ごろの遊び・学びの活動" },
    url: "https://www.cdc.gov/act-early/milestones-in-action/1-year.html",
    sourceUpdatedAt: "2026-02-16",
  },
];

export const DEVELOPMENT_GUIDES: DevelopmentGuide[] = [
  {
    id: "newborn-close-face-and-voice",
    stageId: "NEWBORN",
    category: "CONNECTION",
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
    id: "newborn-soft-song",
    stageId: "NEWBORN",
    category: "SENSES",
    sourceIds: ["cfa-newborn-2025", "aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-09-04",
    nextReviewAt: "2027-03-04",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "익숙한 목소리로 짧게 노래하기",
        summary: "아기가 편안하게 깨어 있을 때 작은 목소리로 짧은 노래를 들려주세요.",
        steps: ["아기를 편안하게 안거나 눕혀 얼굴을 보여줘요.", "같은 짧은 노래를 천천히 불러요.", "표정이나 움직임을 보고 잠시 쉬거나 다시 이어가요."],
        safetyNotes: ["귀 가까이에서 큰 소리를 내지 말고, 놀라거나 고개를 돌리면 멈춰주세요."],
      },
      ja: {
        title: "聞き慣れた声で短く歌う",
        summary: "穏やかに起きている時、小さな声で短い歌を聞かせてみましょう。",
        steps: ["楽な姿勢で抱くか寝かせ、顔を見せます。", "同じ短い歌をゆっくり歌います。", "表情や動きを見て、休んだりまた続けたりします。"],
        safetyNotes: ["耳の近くで大きな音を出さず、驚いたり顔をそむけたりしたらやめてください。"],
      },
    },
  },
  {
    id: "newborn-one-page-book",
    stageId: "NEWBORN",
    category: "PLAY",
    sourceIds: ["aap-share-books-2024"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-09-04",
    nextReviewAt: "2027-03-04",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "그림책 한 장을 천천히 보여주기",
        summary: "책을 끝까지 읽으려 하지 말고 선명한 그림 한 장을 보여주며 목소리를 들려주세요.",
        steps: ["천이나 보드북에서 단순한 그림 한 장을 골라요.", "아기가 보기 편한 거리에서 그림을 보여줘요.", "그림 이름이나 느낌을 짧게 말하고 반응을 기다려요."],
        safetyNotes: ["모서리가 날카롭거나 뜯어져 입에 들어갈 수 있는 책은 사용하지 마세요."],
      },
      ja: {
        title: "絵本の一ページをゆっくり見せる",
        summary: "最後まで読もうとせず、はっきりした絵を一つ見せながら声を聞かせてみましょう。",
        steps: ["布絵本やボードブックから単純な絵を一つ選びます。", "見やすい距離で絵を見せます。", "絵の名前や感じたことを短く話し、反応を待ちます。"],
        safetyNotes: ["角が鋭い本や、破れて口に入るおそれのある本は使わないでください。"],
      },
    },
  },
  {
    id: "one-to-three-sound-turn-taking",
    stageId: "ONE_TO_THREE",
    category: "CONNECTION",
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
    id: "one-to-three-book-rhythm",
    stageId: "ONE_TO_THREE",
    category: "SENSES",
    sourceIds: ["aap-share-books-2024", "aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-09-04",
    nextReviewAt: "2027-03-04",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "그림책 말소리의 리듬 들려주기",
        summary: "짧은 그림책 문장을 천천히 읽으며 말의 높낮이와 리듬을 함께 들려주세요.",
        steps: ["아기가 편안하게 볼 수 있도록 안거나 눕혀요.", "한두 쪽만 천천히 읽고 그림을 가리켜요.", "소리를 내거나 웃으면 잠시 멈추고 답해줘요."],
        safetyNotes: ["아기가 피곤해하거나 고개를 돌리면 책을 덮고 쉬게 해요."],
      },
      ja: {
        title: "絵本の言葉のリズムを聞かせる",
        summary: "短い文章をゆっくり読み、言葉の抑揚やリズムを一緒に聞かせてみましょう。",
        steps: ["楽に見られるよう抱くか寝かせます。", "一、二ページだけゆっくり読み、絵を指します。", "声を出したり笑ったりしたら、少し待って返事をします。"],
        safetyNotes: ["疲れた様子や顔をそむける様子があれば、本を閉じて休ませます。"],
      },
    },
  },
  {
    id: "one-to-three-gentle-dance",
    stageId: "ONE_TO_THREE",
    category: "PLAY",
    sourceIds: ["aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-09-04",
    nextReviewAt: "2027-03-04",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "안고 천천히 리듬 타기",
        summary: "머리와 몸을 안정적으로 받친 채 짧은 노래에 맞춰 아주 천천히 움직여보세요.",
        steps: ["아기의 머리와 목, 몸을 단단히 받쳐 안아요.", "제자리에서 작게 좌우로 움직이며 노래해요.", "아기의 표정을 보며 짧게 끝내요."],
        safetyNotes: ["아기를 흔들거나 빠르게 돌지 말고, 보호자가 졸리거나 균형이 불안할 때는 하지 마세요."],
      },
      ja: {
        title: "抱いてゆっくりリズムを楽しむ",
        summary: "頭と体をしっかり支え、短い歌に合わせてごくゆっくり動いてみましょう。",
        steps: ["頭、首、体をしっかり支えて抱きます。", "その場で小さく左右に動きながら歌います。", "表情を見ながら短く終えます。"],
        safetyNotes: ["揺さぶったり速く回ったりせず、眠い時や足元が不安定な時は行わないでください。"],
      },
    },
  },
  {
    id: "three-to-six-book-and-talk",
    stageId: "THREE_TO_SIX",
    category: "SENSES",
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
    id: "three-to-six-mirror-faces",
    stageId: "THREE_TO_SIX",
    category: "CONNECTION",
    sourceIds: ["aap-power-of-play"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-09-04",
    nextReviewAt: "2027-03-04",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "거울 속 표정을 함께 보기",
        summary: "안전한 거울에 비친 얼굴을 함께 보며 미소나 입 모양을 천천히 따라 해보세요.",
        steps: ["깨지지 않는 아기용 거울을 안정적으로 세워요.", "아기와 함께 얼굴을 비춰 이름을 불러요.", "미소나 입 모양을 천천히 바꾸고 반응을 기다려요."],
        safetyNotes: ["유리 거울이나 날카로운 모서리가 있는 물건은 사용하지 말고 곁에서 지켜봐 주세요."],
      },
      ja: {
        title: "鏡の中の表情を一緒に見る",
        summary: "安全な鏡に映る顔を一緒に見ながら、笑顔や口の形をゆっくりまねしてみましょう。",
        steps: ["割れない赤ちゃん用の鏡を安定させて置きます。", "一緒に顔を映し、名前を呼びます。", "笑顔や口の形をゆっくり変え、反応を待ちます。"],
        safetyNotes: ["ガラスの鏡や鋭い角のある物は使わず、そばで見守ってください。"],
      },
    },
  },
  {
    id: "three-to-six-safe-textures",
    stageId: "THREE_TO_SIX",
    category: "PLAY",
    sourceIds: ["aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-09-04",
    nextReviewAt: "2027-03-04",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "안전한 촉감 두 가지 만나보기",
        summary: "부드러운 천과 매끈한 치발기처럼 촉감이 다른 안전한 물건을 하나씩 만져보게 해주세요.",
        steps: ["깨끗하고 입에 넣어도 안전한 큰 물건 두 개를 준비해요.", "한 번에 하나씩 손 가까이에 놓아 만질 시간을 줘요.", "차갑다, 부드럽다처럼 느낌을 짧게 말해줘요."],
        safetyNotes: ["삼킬 수 있는 크기, 긴 끈, 떨어지는 부품이 있는 물건은 사용하지 마세요."],
      },
      ja: {
        title: "安全な二つの感触に触れる",
        summary: "やわらかい布となめらかな歯固めなど、感触の違う安全な物を一つずつ触らせてみましょう。",
        steps: ["清潔で、口に入れても安全な大きい物を二つ用意します。", "一つずつ手の近くに置き、触れる時間を作ります。", "冷たい、やわらかいなど、感じを短く言葉にします。"],
        safetyNotes: ["飲み込める大きさ、長いひも、外れる部品がある物は使わないでください。"],
      },
    },
  },
  {
    id: "six-to-nine-floor-exploration",
    stageId: "SIX_TO_NINE",
    category: "PLAY",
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
    id: "six-to-nine-peekaboo",
    stageId: "SIX_TO_NINE",
    category: "SENSES",
    sourceIds: ["aap-power-of-play", "aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-09-04",
    nextReviewAt: "2027-03-04",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "손으로 얼굴 가리고 까꿍하기",
        summary: "보호자가 손으로 자기 얼굴을 잠깐 가렸다가 다시 보여주며 아기의 반응을 기다려보세요.",
        steps: ["아기와 마주 보고 이름을 불러요.", "보호자 얼굴만 두 손으로 잠깐 가려요.", "손을 열며 까꿍하고 웃은 뒤 아기의 반응을 기다려요."],
        safetyNotes: ["천이나 손으로 아기의 얼굴을 가리지 말고, 놀라거나 싫어하면 바로 멈춰주세요."],
      },
      ja: {
        title: "手で顔を隠していないいないばあ",
        summary: "保護者が自分の顔を手で少し隠してから見せ、赤ちゃんの反応を待ってみましょう。",
        steps: ["向かい合って名前を呼びます。", "保護者の顔だけを両手で少し隠します。", "手を開いて顔を見せ、笑って反応を待ちます。"],
        safetyNotes: ["布や手で赤ちゃんの顔を覆わず、驚いたり嫌がったりしたらすぐやめてください。"],
      },
    },
  },
  {
    id: "six-to-nine-choose-a-book",
    stageId: "SIX_TO_NINE",
    category: "MOVEMENT",
    sourceIds: ["aap-share-books-2024"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-09-04",
    nextReviewAt: "2027-03-04",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "두 그림책 중 손 뻗어 고르기",
        summary: "서로 다른 그림책 두 권을 가까이 보여주고 아기가 바라보거나 손 뻗는 쪽부터 함께 보세요.",
        steps: ["안정된 자세에서 책 두 권을 나란히 보여줘요.", "재촉하지 않고 바라보거나 손 뻗을 시간을 줘요.", "고른 책의 한두 쪽을 함께 보고 소리 내어 읽어요."],
        safetyNotes: ["무거운 책을 아기 위로 들지 말고, 혼자 안정적으로 앉지 못하면 몸을 받쳐주세요."],
      },
      ja: {
        title: "二冊から手を伸ばして選ぶ",
        summary: "違う絵本を二冊近くに見せ、見つめたり手を伸ばしたりした方から一緒に見てみましょう。",
        steps: ["安定した姿勢で二冊を並べて見せます。", "急かさず、見つめたり手を伸ばしたりするのを待ちます。", "選んだ本を一、二ページ一緒に見て、声に出して読みます。"],
        safetyNotes: ["重い本を赤ちゃんの上に持たず、まだ一人で安定して座れない場合は体を支えてください。"],
      },
    },
  },
  {
    id: "nine-to-twelve-roll-the-ball",
    stageId: "NINE_TO_TWELVE",
    category: "PLAY",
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
  {
    id: "nine-to-twelve-picture-naming",
    stageId: "NINE_TO_TWELVE",
    category: "CONNECTION",
    sourceIds: ["aap-share-books-2024", "aap-first-year-activity-2025"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-09-04",
    nextReviewAt: "2027-03-04",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "아기가 고른 그림 이름 말해주기",
        summary: "아기가 만지거나 바라보는 그림을 따라가며 사물 이름과 소리를 짧게 들려주세요.",
        steps: ["익숙한 사물 그림이 있는 보드북을 펼쳐요.", "아기가 만지거나 보는 그림을 기다려요.", "그림 이름과 소리를 말하고 다음 페이지도 아기가 이끌게 해요."],
        safetyNotes: ["책을 끝까지 보게 하거나 정답을 요구하지 말고, 뜯어진 책은 치워주세요."],
      },
      ja: {
        title: "選んだ絵の名前を伝える",
        summary: "触ったり見つめたりした絵を追い、物の名前や音を短く伝えてみましょう。",
        steps: ["身近な物の絵があるボードブックを開きます。", "触ったり見つめたりする絵を待ちます。", "絵の名前や音を言い、次のページも赤ちゃんの興味に合わせます。"],
        safetyNotes: ["最後まで見ることや正解を求めず、破れた本は片づけてください。"],
      },
    },
  },
  {
    id: "nine-to-twelve-container-play",
    stageId: "NINE_TO_TWELVE",
    category: "MOVEMENT",
    sourceIds: ["cdc-one-year-2026", "aap-power-of-play"],
    contentVersion: DEVELOPMENT_CONTENT_VERSION,
    sourceCheckedAt: "2026-09-04",
    nextReviewAt: "2027-03-04",
    adjustedAgePolicy: "CONSULT_CLINICIAN_FOR_PRETERM",
    copy: {
      ko: {
        title: "큰 블록을 통에 넣고 꺼내기",
        summary: "입에 들어가지 않는 큰 블록과 가벼운 통으로 넣고 꺼내는 놀이를 함께 해보세요.",
        steps: ["안정된 바닥에 가벼운 통과 큰 블록 두세 개를 놓아요.", "보호자가 블록 하나를 통에 넣어 보여줘요.", "아기가 넣거나 꺼내는 방식을 정하지 않고 기다려요."],
        safetyNotes: ["삼킬 수 있는 작은 물건이나 무겁고 깨지는 통은 사용하지 말고 계속 곁에서 지켜봐 주세요."],
      },
      ja: {
        title: "大きなブロックを容器に出し入れする",
        summary: "口に入らない大きなブロックと軽い容器で、出し入れする遊びを一緒にしてみましょう。",
        steps: ["安定した床に軽い容器と大きなブロックを二、三個置きます。", "保護者が一つ入れて見せます。", "入れ方や出し方を決めず、赤ちゃんの動きを待ちます。"],
        safetyNotes: ["飲み込める小さな物や重く割れる容器は使わず、ずっとそばで見守ってください。"],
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

export function developmentGuideDismissalKey(guide: DevelopmentGuide) {
  return `${guide.contentVersion}:${guide.id}`;
}

export function homeDevelopmentGuide(baby: Baby, now: number | Date = new Date(), dismissedGuideKeys: readonly string[] = []) {
  const ageDays = babyCalendarAgeDays(baby, now);
  const stage = developmentStageForAge(ageDays);
  if (!stage) return null;
  const guides = developmentGuidesForStage(stage.id).filter((guide) => !dismissedGuideKeys.includes(developmentGuideDismissalKey(guide)));
  return guides.length ? guides[ageDays % guides.length] : null;
}

export function developmentSource(sourceId: string) {
  return DEVELOPMENT_SOURCES.find((source) => source.id === sourceId) ?? null;
}
