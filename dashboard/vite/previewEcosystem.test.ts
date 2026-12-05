import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { detectEcosystem, ecosystemModule } from "./previewEcosystem";

function app(manifest: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), "dslinter-ecosystem-"));
  writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
  return root;
}

it("detects only libraries the preview app declares", () => {
  const root = app({
    dependencies: { "react-router-dom": "^7", "@tanstack/react-query": "^5", pinia: "^3" },
  });
  expect(detectEcosystem(root, "react")).toEqual({
    "react-router": "react-router-dom",
    "tanstack-query": "@tanstack/react-query",
  });
  expect(detectEcosystem(root, "vue")).toEqual({ pinia: "pinia" });
  expect(detectEcosystem(app({ dependencies: { "react-router": "^7" } }), "react")).toEqual({
    "react-router": "react-router",
  });
});

it("leaves Nuxt apps to their own plugins", () => {
  expect(
    detectEcosystem(app({ dependencies: { pinia: "^3", "vue-router": "^4" } }), "vue", true),
  ).toEqual({});
});

it("registers lazy loaders", () => {
  const source = ecosystemModule({ pinia: "pinia" });
  expect(source).toContain('"pinia": () => import("pinia")');
  expect(ecosystemModule({ "react-router": "@tanstack/react-query" })).not.toContain("import");
  expect(ecosystemModule({ pinia: '"); alert(1); ("' } as never)).not.toContain("alert");
  expect(ecosystemModule({})).toBe("globalThis.__dslinterEcosystem = {\n\n};\n");
});
