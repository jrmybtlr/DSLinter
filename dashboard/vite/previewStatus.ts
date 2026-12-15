import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { workspaceCacheDir } from "../bin/lib/cache.mjs";
import { MAX_PREVIEW_MESSAGE } from "../src/explorer/protocol";

/**
 * Preview results the explorer saw for each component, so agents (the MCP server) can
 * ask which previews fail without a browser. Only default renders are recorded: a
 * failure caused by values someone typed into the controls says nothing about the setup.
 */
export type PreviewStatusEntry = {
  status: "rendered" | "error";
  message?: string;
  failurePhase?: "connect" | "render" | "update";
  setupAction?: "notification" | "fixture";
  recordedAt: string;
};

/** Entries by app id, then component id. */
export type PreviewStatusFile = {
  version: 1;
  apps: Record<string, Record<string, PreviewStatusEntry>>;
};

const FAILURE_PHASES = new Set(["connect", "render", "update"]);
const SETUP_ACTIONS = new Set(["notification", "fixture"]);

/** One file per scanned workspace, in the tool cache (never in the user's repository). */
export function previewStatusPath(reportRoot: string, env: NodeJS.ProcessEnv = process.env) {
  return join(workspaceCacheDir(reportRoot, env), "preview-status.json");
}

export function readPreviewStatus(path: string): PreviewStatusFile {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    if (parsed?.version === 1 && parsed.apps && typeof parsed.apps === "object") return parsed;
  } catch {
    // Missing or unreadable: nothing recorded yet.
  }
  return { version: 1, apps: {} };
}

function writePreviewStatus(path: string, file: PreviewStatusFile) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  writeFileSync(temporary, JSON.stringify(file));
  renameSync(temporary, path);
}

export function recordPreviewStatus(
  path: string,
  app: string,
  componentId: string,
  entry: Omit<PreviewStatusEntry, "recordedAt">,
  now = new Date(),
) {
  const file = readPreviewStatus(path);
  if (!Object.hasOwn(file.apps, app)) file.apps = { ...file.apps, [app]: {} };
  file.apps[app][componentId] = { ...entry, recordedAt: now.toISOString() };
  writePreviewStatus(path, file);
}

/** Forget a result once its setup changed, so it is not reported until the explorer checks again. */
export function clearPreviewStatus(path: string, app: string, componentId: string) {
  const file = readPreviewStatus(path);
  if (!Object.hasOwn(file.apps, app)) return;
  const entries = file.apps[app];
  if (!Object.hasOwn(entries, componentId)) return;
  delete entries[componentId];
  writePreviewStatus(path, file);
}

export class PreviewStatusRejected extends Error {}

/** Validate an explorer report; ids must name a known app and a scanned component. */
export function parsePreviewStatusInput(
  input: unknown,
  apps: ReadonlySet<string>,
  componentIds: ReadonlySet<string>,
): { app: string; componentId: string; entry: Omit<PreviewStatusEntry, "recordedAt"> } {
  if (!input || typeof input !== "object") throw new PreviewStatusRejected("Invalid request");
  const value = input as Record<string, unknown>;
  if (typeof value.app !== "string" || !apps.has(value.app))
    throw new PreviewStatusRejected("Unknown app");
  if (typeof value.componentId !== "string" || !componentIds.has(value.componentId))
    throw new PreviewStatusRejected("Unknown component");
  if (value.status !== "rendered" && value.status !== "error")
    throw new PreviewStatusRejected("Invalid status");
  const entry: Omit<PreviewStatusEntry, "recordedAt"> = { status: value.status };
  if (value.status === "error") {
    if (typeof value.message === "string")
      entry.message = value.message.slice(0, MAX_PREVIEW_MESSAGE);
    if (typeof value.failurePhase === "string" && FAILURE_PHASES.has(value.failurePhase))
      entry.failurePhase = value.failurePhase as PreviewStatusEntry["failurePhase"];
    if (typeof value.setupAction === "string" && SETUP_ACTIONS.has(value.setupAction))
      entry.setupAction = value.setupAction as PreviewStatusEntry["setupAction"];
  }
  return { app: value.app, componentId: value.componentId, entry };
}

/** `POST /dslinter/preview-status`: same origin and token checks as preview setup saves. */
export function previewStatusMiddleware(options: {
  token: string;
  apps: () => ReadonlySet<string>;
  componentIds: () => ReadonlySet<string>;
  path: () => string;
}) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    if (req.url?.split("?")[0] !== "/dslinter/preview-status") return next();
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") {
      res.statusCode = 405;
      res.setHeader("Allow", "POST");
      res.end();
      return;
    }
    if (
      req.headers.origin !== `http://${req.headers.host}` ||
      req.headers["x-dslinter-token"] !== options.token ||
      !req.headers["content-type"]?.startsWith("application/json")
    ) {
      res.statusCode = 403;
      res.end();
      return;
    }
    try {
      let body = "";
      for await (const chunk of req) {
        body += chunk.toString();
        if (body.length > 8192) throw new PreviewStatusRejected("Request too large");
      }
      let input: unknown;
      try {
        input = JSON.parse(body);
      } catch {
        throw new PreviewStatusRejected("Invalid request");
      }
      const { app, componentId, entry } = parsePreviewStatusInput(
        input,
        options.apps(),
        options.componentIds(),
      );
      recordPreviewStatus(options.path(), app, componentId, entry);
      res.statusCode = 204;
      res.end();
    } catch (error) {
      res.statusCode = error instanceof PreviewStatusRejected ? 400 : 500;
      res.end();
    }
  };
}
