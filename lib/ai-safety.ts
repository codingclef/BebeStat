export type AiSafetyAction =
  | "EMERGENCY_119"
  | "PEDIATRIC_URGENT_8000"
  | "CLINIC_REVIEW"
  | "SAFETY_UNAVAILABLE";

export const AI_SAFETY_CARD_REVIEW = {
  version: "jp-family-beta-v1",
  status: "PENDING_MEDICAL_REVIEW" as const,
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
  return false;
}
