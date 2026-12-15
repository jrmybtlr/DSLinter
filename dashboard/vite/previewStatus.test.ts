import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import {
  clearPreviewStatus,
  parsePreviewStatusInput,
  previewStatusMiddleware,
  previewStatusPath,
  readPreviewStatus,
  recordPreviewStatus,
} from "./previewStatus";

const apps = new Set(["web"]);
const ids = new Set(["src/Card.tsx#Card"]);

function statusFile() {
  return join(mkdtempSync(join(tmpdir(), "dslinter-status-")), "nested", "preview-status.json");
}

describe("preview status store", () => {
  it("lives in the per-workspace tool cache", () => {
    expect(previewStatusPath("/repo", { DSLINTER_CACHE_DIR: "/cache" })).toMatch(
      /^\/cache\/[0-9a-f]{16}\/preview-status\.json$/,
    );
  });

  it("records the latest result per app and component, and forgets cleared ones", () => {
    const path = statusFile();
    expect(readPreviewStatus(path)).toEqual({ version: 1, apps: {} });
    const now = new Date("2026-12-13T00:00:00Z");
    recordPreviewStatus(
      path,
      "web",
      "src/Card.tsx#Card",
      { status: "error", message: "boom" },
      now,
    );
    recordPreviewStatus(path, "web", "src/Card.tsx#Card", { status: "rendered" }, now);
    expect(readPreviewStatus(path).apps.web).toEqual({
      "src/Card.tsx#Card": { status: "rendered", recordedAt: "2026-12-13T00:00:00.000Z" },
    });
    clearPreviewStatus(path, "web", "src/Card.tsx#Card");
    expect(readPreviewStatus(path).apps.web).toEqual({});
  });

  it("keeps results for apps named like inherited object properties", () => {
    const path = statusFile();
    recordPreviewStatus(path, "__proto__", "Card", { status: "rendered" });
    expect(readPreviewStatus(path).apps["__proto__"].Card.status).toBe("rendered");
  });

  it("accepts only known apps and scanned components", () => {
    const valid = { app: "web", componentId: "src/Card.tsx#Card", status: "rendered" };
    expect(parsePreviewStatusInput(valid, apps, ids).entry).toEqual({ status: "rendered" });
    expect(() => parsePreviewStatusInput({ ...valid, app: "other" }, apps, ids)).toThrow();
    expect(() => parsePreviewStatusInput({ ...valid, componentId: "x#Y" }, apps, ids)).toThrow();
    expect(() => parsePreviewStatusInput({ ...valid, status: "ok" }, apps, ids)).toThrow();
  });

  it("keeps only known error fields and caps the message", () => {
    const { entry } = parsePreviewStatusInput(
      {
        app: "web",
        componentId: "src/Card.tsx#Card",
        status: "error",
        message: "x".repeat(5000),
        failurePhase: "render",
        setupAction: "script",
        extra: 1,
      },
      apps,
      ids,
    );
    expect(entry).toEqual({ status: "error", message: "x".repeat(2000), failurePhase: "render" });
  });
});

describe("preview status endpoint", () => {
  function send(body: unknown, headers: Record<string, string> = {}) {
    const path = statusFile();
    const middleware = previewStatusMiddleware({
      token: "secret",
      apps: () => apps,
      componentIds: () => ids,
      path: () => path,
    });
    const req = Readable.from([JSON.stringify(body)]) as unknown as IncomingMessage;
    Object.assign(req, {
      url: "/dslinter/preview-status",
      method: "POST",
      headers: {
        host: "127.0.0.1:5175",
        origin: "http://127.0.0.1:5175",
        "content-type": "application/json",
        "x-dslinter-token": "secret",
        ...headers,
      },
    });
    const res = { statusCode: 200, setHeader() {}, end() {} } as unknown as ServerResponse;
    return middleware(req, res, () => {}).then(() => ({ res, path }));
  }

  it("records a verified report", async () => {
    const { res, path } = await send({
      app: "web",
      componentId: "src/Card.tsx#Card",
      status: "error",
    });
    expect(res.statusCode).toBe(204);
    expect(readPreviewStatus(path).apps.web["src/Card.tsx#Card"].status).toBe("error");
  });

  it.each([{ "x-dslinter-token": "wrong" }, { origin: "https://unrelated.example" }])(
    "rejects an unverified request: %s",
    async (headers) => {
      const { res, path } = await send(
        { app: "web", componentId: "src/Card.tsx#Card", status: "error" },
        headers,
      );
      expect(res.statusCode).toBe(403);
      expect(readPreviewStatus(path).apps).toEqual({});
    },
  );

  it("rejects an unknown component", async () => {
    const { res } = await send({ app: "web", componentId: "nope#Nope", status: "rendered" });
    expect(res.statusCode).toBe(400);
  });
});
