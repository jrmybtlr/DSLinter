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
