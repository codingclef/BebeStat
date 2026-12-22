import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const componentsDirectory = join(process.cwd(), "components");

function componentSources() {
  return readdirSync(componentsDirectory)
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => ({ file, source: readFileSync(join(componentsDirectory, file), "utf8") }));
}

describe("user-interface architecture contracts", () => {
  it("renders every datetime-local input through the shared mobile-safe component", () => {
    const owners = componentSources()
      .filter(({ source }) => source.includes('type="datetime-local"'))
      .map(({ file }) => file);

    expect(owners).toEqual(["DateTimeLocalField.tsx"]);
    expect(readFileSync(join(componentsDirectory, "EditRecordSheet.tsx"), "utf8")).toContain("<DateTimeLocalField");
    expect(readFileSync(join(componentsDirectory, "V02Views.tsx"), "utf8")).toContain("<DateTimeLocalField");
  });

  it("keeps raw analysis sample counts out of the view component", () => {
    const source = readFileSync(join(componentsDirectory, "V02Views.tsx"), "utf8");
    expect(source).not.toContain("baselineSampleCount");
    expect(source).not.toMatch(/[`'\"]n=/);
  });

  it("shows comparison values in chronological baseline-to-current order", () => {
    const source = readFileSync(join(componentsDirectory, "V02Views.tsx"), "utf8");
    expect(source).toMatch(/item\.baseline[\s\S]{0,180}→[\s\S]{0,180}item\.current/);
  });

  it("keeps reviewed development content read-only and outside every sync path", () => {
    const viewSource = readFileSync(join(componentsDirectory, "DevelopmentGuidesView.tsx"), "utf8");
    const contentSource = readFileSync(join(process.cwd(), "lib", "development-guides.ts"), "utf8");
    const forbiddenRuntimeCalls = /supabase|remote-sync|care-repository|localMutations|useLiveQuery|fetch\s*\(/i;

    expect(viewSource).not.toMatch(forbiddenRuntimeCalls);
    expect(contentSource).not.toMatch(forbiddenRuntimeCalls);
  });

  it("keeps analysis visualization read-only and outside every sync path", () => {
    const viewSource = readFileSync(join(componentsDirectory, "AnalysisVisualization.tsx"), "utf8");
    const calculationSource = readFileSync(join(process.cwd(), "lib", "analysis-visualization.ts"), "utf8");
    const forbiddenRuntimeCalls = /supabase|remote-sync|care-repository|localMutations|useLiveQuery|fetch\s*\(|\.put\s*\(|\.add\s*\(|\.delete\s*\(/i;

    expect(viewSource).not.toMatch(forbiddenRuntimeCalls);
    expect(calculationSource).not.toMatch(forbiddenRuntimeCalls);
  });
});
