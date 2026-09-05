export type AiSafetyAction =
  | "EMERGENCY_119"
  | "PEDIATRIC_URGENT_8000"
  | "CLINIC_REVIEW"
  | "SAFETY_UNAVAILABLE";

type AiSafetyCardReview = {
  version: string;
  status: "PENDING_MEDICAL_REVIEW" | "APPROVED";
  reviewedAt: string | null;
  reviewer: string | null;
};

export const AI_SAFETY_CARD_REVIEW: AiSafetyCardReview = {
  version: "jp-family-beta-v1",
  status: "PENDING_MEDICAL_REVIEW",
  reviewedAt: null,
  reviewer: null,
};

const PRIORITY: AiSafetyAction[] = [
  "SAFETY_UNAVAILABLE",
  "EMERGENCY_119",
  "PEDIATRIC_URGENT_8000",
  "CLINIC_REVIEW",
];

export function selectHighestSafetyAction(actions: AiSafetyAction[]) {
  return PRIORITY.find((action) => actions.includes(action)) ?? "SAFETY_UNAVAILABLE";
}

export function isSafetyCardActivationReady() {
  return AI_SAFETY_CARD_REVIEW.status === "APPROVED"
    && Boolean(AI_SAFETY_CARD_REVIEW.reviewedAt && AI_SAFETY_CARD_REVIEW.reviewer);
}
