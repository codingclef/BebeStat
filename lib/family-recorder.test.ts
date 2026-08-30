import { describe, expect, it } from "vitest";
import { familyRecorderLabel } from "./family-recorder";

const recorders = [
  { userId: "owner-id", role: "owner" as const },
  { userId: "parent-id", role: "parent" as const },
];

describe("familyRecorderLabel", () => {
  it("labels the two family roles consistently on either parent's device", () => {
    expect(familyRecorderLabel("owner-id", recorders, "ko")).toBe("아빠");
    expect(familyRecorderLabel("parent-id", recorders, "ko")).toBe("엄마");
    expect(familyRecorderLabel("owner-id", recorders, "ja")).toBe("パパ");
    expect(familyRecorderLabel("parent-id", recorders, "ja")).toBe("ママ");
  });

  it("does not misidentify missing remote metadata as the current user", () => {
    expect(familyRecorderLabel(null, recorders, "ko")).toBe("동기화 후 확인");
    expect(familyRecorderLabel(null, [], "ja", true)).toBe("この端末");
  });
});
