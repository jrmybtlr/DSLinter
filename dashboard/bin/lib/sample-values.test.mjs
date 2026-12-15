import { describe, expect, it } from "vitest";
import { sampleImage, sampleNumber, sampleString } from "./sample-values.mjs";

describe("sample values", () => {
  it("is deterministic for the same prop and row", () => {
    expect(sampleString("authorName", 1)).toBe(sampleString("authorName", 1));
    expect(sampleString("authorName", 0)).not.toBe(sampleString("authorName", 1));
  });

  it("picks generators from the prop name", () => {
    expect(sampleString("email")).toMatch(/^[^@\s]+@example\.test$/);
    expect(sampleString("avatarUrl")).toMatch(/^data:image\/svg\+xml,/);
    expect(sampleString("href")).toBe("#");
    expect(sampleString("to")).toMatch(/^\/\w+/);
    expect(sampleString("userId", 2)).toBe("example-3");
    expect(sampleString("createdAt")).toBe("2025-06-02T09:00:00");
    expect(sampleString("author")).toMatch(/^[A-Z][\w'-]+ [A-Z]/);
    expect(sampleString("somethingOdd")).toBe("Example something odd");
  });

  it("never repeats labels between consecutive rows", () => {
    const labels = [0, 1, 2].map((index) => sampleString("label", index));
    expect(new Set(labels).size).toBe(3);
  });

  it("keeps progress values visible and amounts realistic", () => {
    expect(sampleNumber("progress")).toBeGreaterThan(0);
    expect(sampleNumber("price")).toBeGreaterThanOrEqual(5);
  });

  it("makes local images with no network dependency", () => {
    const image = decodeURIComponent(sampleImage("avatar"));
    expect(image).toContain('width="96"');
    expect(image).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });
});

describe("dashboard samples", () => {
  it("keeps identity fields consistent across naming conventions and call order", () => {
    for (const row of [0, 1, 2]) {
      const email = sampleString("email", row);
      const first = sampleString("firstName", row);
      const last = sampleString("last_name", row);
      expect(sampleString("name", row)).toBe(`${first} ${last}`);
      expect(sampleString("initials", row)).toBe(first[0] + last[0]);
      expect(email).toBe(`${sampleString("username", row)}@example.test`);
    }
  });

  it("steps dates separately from timestamps and ignores unrelated suffixes", () => {
    expect(sampleString("start_date", 1)).toBe("2025-06-03");
    expect(sampleString("updatedAt", 1)).toBe("2025-06-02T10:00:00");
    expect(sampleString("format")).toBe("Example format");
    expect(sampleString("candidate")).toBe("Example candidate");
  });

  it("keeps progress and probabilities within their scales", () => {
    expect(sampleNumber("min")).toBeLessThan(sampleNumber("value"));
    expect(sampleNumber("max")).toBeGreaterThan(sampleNumber("value"));
    expect(sampleNumber("conversionRatio")).toBeLessThan(1);
    expect(sampleNumber("duration")).toBe(1);
  });
});
