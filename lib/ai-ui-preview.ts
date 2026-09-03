export function isAiUiPreviewEnabled(value = process.env.HARUWA_AI_UI_PREVIEW_ENABLED) {
  return value === "true";
}
