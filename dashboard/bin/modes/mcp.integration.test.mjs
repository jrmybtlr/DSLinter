import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { expect, it } from "vitest";

const cli = resolve(import.meta.dirname, "../dslinter.mjs");

it("dslinter mcp exits when its client closes stdin, even while a dev server is up", async () => {
  // A dev server whose /events stream never ends: the MCP server's live-reload watch holds it open.
  const dev = createServer((req, res) => {
    if (req.url === "/events") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(":ok\n\n");
      return;
    }
    res.writeHead(404).end();
  });
  dev.listen(0, "127.0.0.1");
  await once(dev, "listening");
  const devUrl = `http://127.0.0.1:${dev.address().port}`;

  const cwd = mkdtempSync(join(tmpdir(), "dslinter-mcp-"));
  const child = spawn(process.execPath, [cli, "mcp"], {
    cwd,
    env: { ...process.env, DSLINTER_MCP_DEV_URL: devUrl, CI: "" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  try {
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test", version: "1" },
        },
      })}\n`,
    );
    let stdout = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    await new Promise((resolveReady, reject) => {
      const timer = setTimeout(() => reject(new Error("no initialize response")), 30_000);
      child.stdout.on("data", () => {
        if (stdout.includes('"id":1')) {
          clearTimeout(timer);
          resolveReady();
        }
      });
    });

    const exited = once(child, "exit");
    child.stdin.end();
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("dslinter mcp kept running after stdin closed")), 10_000),
    );
    const [code] = await Promise.race([exited, timeout]);
    expect(code).toBe(0);
  } finally {
    child.kill();
    dev.closeAllConnections();
    dev.close();
  }
}, 60_000);
