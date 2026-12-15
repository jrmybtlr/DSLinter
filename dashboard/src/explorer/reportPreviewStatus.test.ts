import { afterEach, expect, it, vi } from "vitest";
import { PREVIEW_PROTOCOL } from "./protocol";
import { reportPreviewStatus } from "./reportPreviewStatus";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("truncates long errors before they exceed the status endpoint request limit", () => {
  const fetch = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("fetch", fetch);
  reportPreviewStatus(
    "web",
    "Card",
    { protocol: PREVIEW_PROTOCOL, type: "error", message: "x".repeat(10000) },
    "token",
  );
  expect(JSON.parse(fetch.mock.calls[0][1].body).message).toBe("x".repeat(2000));
});
