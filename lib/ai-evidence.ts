import type { AiThreadScope } from "@/lib/ai-runtime";

export type AiEvidenceClaim = {
  quote: string;
  factIds: string[];
};

export class AiEvidenceValidationError extends Error {
  constructor() {
    super("AI_EVIDENCE_INVALID");
    this.name = "AiEvidenceValidationError";
  }
}

function factIds(value: unknown, result = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((item) => factIds(item, result));
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (key === "fact_id" && typeof item === "string") result.add(item);
      else factIds(item, result);
    }
  }
  return result;
}

function zeroCountFactIds(value: unknown, result = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((item) => zeroCountFactIds(item, result));
  } else if (value && typeof value === "object") {
    const fact = value as Record<string, unknown>;
    if (typeof fact.fact_id === "string" && fact.recorded_count === 0) result.add(fact.fact_id);
    Object.values(fact).forEach((item) => zeroCountFactIds(item, result));
  }
  return result;
}

function numericSentences(text: string) {
  return text
    .split(/(?<=[!?。！？])|(?<=\.)(?![0-9０-９])|\n+/u)
    .map((sentence) => sentence.trim())
    .filter((sentence) => /[0-9０-９]/u.test(sentence));
}

export function validateAiEvidence(input: {
  scope: AiThreadScope;
  text: string;
  facts: unknown | null;
  claims: AiEvidenceClaim[];
}) {
  const knownFactIds = factIds(input.facts);
  const zeroCountIds = zeroCountFactIds(input.facts);
  const claims = input.claims;
  if (typeof input.text !== "string" || !Array.isArray(claims) || claims.length > 20
    || (input.scope === "GENERAL" && claims.length > 0)) {
    throw new AiEvidenceValidationError();
  }

  const seen = new Set<string>();
  for (const claim of claims) {
    if (!claim || typeof claim !== "object" || Object.keys(claim).length !== 2
      || !Object.keys(claim).every((key) => key === "quote" || key === "factIds")
      || typeof claim.quote !== "string" || claim.quote !== claim.quote.trim()
      || claim.quote.length < 1 || claim.quote.length > 500 || /[\u0000-\u001f\u007f-\u009f]/u.test(claim.quote)
      || !input.text.includes(claim.quote)
      || !Array.isArray(claim.factIds) || claim.factIds.length < 1 || claim.factIds.length > 8
      || new Set(claim.factIds).size !== claim.factIds.length
      || claim.factIds.some((id) => typeof id !== "string" || !knownFactIds.has(id))) {
      throw new AiEvidenceValidationError();
    }
    if (claim.factIds.some((id) => zeroCountIds.has(id))
      && /[0０]/u.test(claim.quote) && !/(기록|記録)/u.test(claim.quote)) {
      throw new AiEvidenceValidationError();
    }
    const key = `${claim.quote}\u0000${claim.factIds.join("\u0000")}`;
    if (seen.has(key)) throw new AiEvidenceValidationError();
    seen.add(key);
  }

  const numeric = numericSentences(input.text);
  if (numeric.some((sentence) => !claims.some((claim) => sentence.includes(claim.quote)))) {
    throw new AiEvidenceValidationError();
  }
  return claims;
}
