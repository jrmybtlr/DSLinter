import { expect, it } from "vitest";
import type { LintFinding, TokenCandidate, WorkspaceReport } from "../types/report";
import { matchingPaths } from "./normalize-paths";
import { tokenSummary } from "./tokenSummary";

const path = "C:\\app\\src\\Card.tsx";
const color: TokenCandidate = {
  kind: "color",
  category: "color",
  value: "#123456",
  reference_count: 3,
  file_count: 1,
  files: [path],
  locations: [{ path, line: 4 }],
  suggested_token: "--color-brand",
  recommended: true,
};

it("returns ranked recommendations on request even without CSS definitions", () => {
  const report = {
    root: "C:\\app",
    token_candidates: {
      colors: [color, { ...color, reference_count: 1, recommended: false }],
      arbitrary_classes: [],
      inline_styles: [
        {
          ...color,
          kind: "inline_style",
          category: "spacing",
          value: "padding: 3px",
          reference_count: 5,
        },
      ],
    },
  } as WorkspaceReport;
  expect(tokenSummary(report)).toEqual({ tokens: [], unused_count: 0 });
  const ranked = tokenSummary(report, undefined, 1);
  expect("candidate_count" in ranked && ranked.candidate_count).toBe(2);
  expect("candidates" in ranked && ranked.candidates.map((c) => c.value)).toEqual(["padding: 3px"]);
  const filtered = tokenSummary(report, "color", 1);
  expect("candidates" in filtered && filtered.candidates[0]?.locations).toEqual([
    { path: "src/Card.tsx", line: 4 },
  ]);
  expect(color.locations[0]?.path).toBe(path);
});

it("counts unused names once across scopes within the selected category", () => {
  const base = { name: "--brand", category: "color", value: "#123456", path, line: 1 };
  const report = {
    css_tokens: {
      definitions: [
        { ...base, scope: "root" },
        { ...base, scope: "selector" },
        { ...base, scope: "root", name: "--gap", category: "spacing", value: "3px" },
      ],
      usage_by_token: [],
      unused_tokens: ["--brand", "--gap"],
    },
  } as WorkspaceReport;
  expect(tokenSummary(report).unused_count).toBe(2);
  expect(tokenSummary(report, "color").unused_count).toBe(1);
  expect(tokenSummary(report, "radius").unused_count).toBe(0);
});

it("matches complete path segments for edit verification", () => {
  const finding = { path: "src/IconButton.tsx" } as LintFinding;
  const matches = (path: string) => matchingPaths([path], "C:\\app")(finding);
  expect(matches("Button.tsx")).toBe(false);
  expect(matches("other/src/IconButton.tsx")).toBe(false);
  expect(matches("IconButton.tsx")).toBe(true);
  expect(matches("./src/IconButton.tsx")).toBe(true);
  expect(matches("C:\\app\\src\\IconButton.tsx")).toBe(true);
});
