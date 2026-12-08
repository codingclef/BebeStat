export function isAiUiPreviewEnabled(value = process.env.BEBESTAT_AI_UI_PREVIEW_ENABLED) {
  return value === "true";
}
