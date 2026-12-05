import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { EcosystemId } from "../src/explorer/ecosystem";

/** Packages, in preference order, that provide each library's setup API. */
const PACKAGES: Record<"react" | "vue", [EcosystemId, string[]][]> = {
  react: [
    ["react-router", ["react-router-dom", "react-router"]],
    ["tanstack-query", ["@tanstack/react-query"]],
  ],
  vue: [
    ["pinia", ["pinia"]],
    ["vue-router", ["vue-router"]],
    ["vue-i18n", ["vue-i18n"]],
  ],
};

/**
 * Libraries the preview app declares directly. Transitive installs are ignored so a component
 * library's own dependencies never change how an app's previews mount. Nuxt installs its router,
 * stores and i18n through its own plugins, which the Nuxt preview setup already applies.
 */
export function detectEcosystem(
  appRoot: string,
  framework: "react" | "vue",
  nuxt = false,
): Partial<Record<EcosystemId, string>> {
  if (nuxt) return {};
  let manifest: Record<string, Record<string, string> | undefined> = {};
  try {
    manifest = JSON.parse(readFileSync(join(appRoot, "package.json"), "utf8"));
  } catch {
    return {};
  }
  const declared = new Set(
    ["dependencies", "devDependencies", "peerDependencies"].flatMap((field) =>
      Object.keys(manifest[field] || {}),
    ),
  );
  const detected: Partial<Record<EcosystemId, string>> = {};
  for (const [id, specifiers] of PACKAGES[framework] || []) {
    const specifier = specifiers.find((name) => declared.has(name));
    if (specifier) detected[id] = specifier;
  }
  return detected;
}

/**
 * Generated source for each loader, written out in full so no value read from the app's
 * package.json is ever placed into code.
 */
const LOADERS: Record<EcosystemId, Record<string, string>> = {
  "react-router": {
    "react-router-dom": '  "react-router": () => import("react-router-dom"),',
    "react-router": '  "react-router": () => import("react-router"),',
  },
  "tanstack-query": {
    "@tanstack/react-query": '  "tanstack-query": () => import("@tanstack/react-query"),',
  },
  pinia: { pinia: '  "pinia": () => import("pinia"),' },
  "vue-router": { "vue-router": '  "vue-router": () => import("vue-router"),' },
  "vue-i18n": { "vue-i18n": '  "vue-i18n": () => import("vue-i18n"),' },
};

/** Registers lazy loaders; a library is only imported once a preview needs it. */
export function ecosystemModule(detected: Partial<Record<EcosystemId, string>>): string {
  const entries = Object.entries(detected).flatMap(([id, specifier]) => {
    const line = Object.hasOwn(LOADERS, id)
      ? LOADERS[id as EcosystemId][specifier as string]
      : undefined;
    return typeof line === "string" ? [line] : [];
  });
  return `globalThis.__dslinterEcosystem = {\n${entries.join("\n")}\n};\n`;
}
