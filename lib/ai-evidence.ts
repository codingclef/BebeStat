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

function numericSentences(text: string) {
  return text
    .split(/(?<=[.!?。！？])|\n+/u)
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
  const claims = input.claims;
  if (!Array.isArray(claims) || claims.length > 20 || (input.scope === "GENERAL" && claims.length > 0)) {
    throw new AiEvidenceValidationError();
  }

  const seen = new Set<string>();
  for (const claim of claims) {
    if (!claim || typeof claim !== "object" || typeof claim.quote !== "string"
      || claim.quote.length < 1 || claim.quote.length > 500 || !input.text.includes(claim.quote)
      || !Array.isArray(claim.factIds) || claim.factIds.length < 1 || claim.factIds.length > 8
      || new Set(claim.factIds).size !== claim.factIds.length
      || claim.factIds.some((id) => typeof id !== "string" || !knownFactIds.has(id))) {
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
