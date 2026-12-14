import { describe, expect, it } from "vitest";
import { formatCheckSummary, parseCheckArgs } from "./check.mjs";

describe("parseCheckArgs", () => {
  it("reads the path, repeatable components and tuning flags", () => {
    expect(
      parseCheckArgs([
        "apps/web",
        "--component",
        "Button",
        "--component=src/Card.tsx#Card",
        "--app=web",
        "--concurrency",
        "2",
        "--timeout=10",
        "--json",
      ]),
    ).toEqual({
      path: "apps/web",
      components: ["Button", "src/Card.tsx#Card"],
      app: "web",
      concurrency: 2,
      timeoutMs: 10_000,
      json: true,
      help: false,
    });
    expect(parseCheckArgs([])).toMatchObject({ path: null, concurrency: 4, timeoutMs: 45_000 });
  });

  it("rejects missing values, bad numbers and unknown flags", () => {
    expect(() => parseCheckArgs(["--component"])).toThrow(/needs a value/);
    expect(() => parseCheckArgs(["--app", "--json"])).toThrow(/needs a value/);
    expect(() => parseCheckArgs(["--timeout", "0"])).toThrow(/positive number/);
    expect(() => parseCheckArgs(["--fast"])).toThrow(/unknown option/);
    expect(() => parseCheckArgs(["a", "b"])).toThrow(/unexpected argument/);
  });
});

describe("formatCheckSummary", () => {
  it("lists failures with the first line of the error, then skipped components and totals", () => {
    const text = formatCheckSummary({
      results: [
        { id: "a#A", name: "A", app: "web", path: "src/A.tsx", status: "rendered" },
        {
          id: "b#B",
          name: "B",
          app: "web",
          path: "src/B.tsx",
          status: "error",
          message: "Cannot read title\n    at B",
          setupAction: "fixture",
        },
      ],
      skipped: [{ id: "c#C", name: "C", path: "src/C.vue", reason: "No Vue app" }],
    });
    expect(text).toBe(
      "✗ B  src/B.tsx\n    Cannot read title (fix: dslinter_write_preview_fixture)\n" +
        "- C  src/C.vue\n    No Vue app\n" +
        "1 rendered · 1 failing · 1 skipped\n",
    );
  });
});
