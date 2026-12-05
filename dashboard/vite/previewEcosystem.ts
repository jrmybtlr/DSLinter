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

/** Registers lazy loaders; a library is only imported once a preview needs it. */
export function ecosystemModule(detected: Partial<Record<EcosystemId, string>>): string {
  const entries = Object.entries(detected).map(
    ([id, specifier]) => `  ${JSON.stringify(id)}: () => import(${JSON.stringify(specifier)}),`,
  );
  return `globalThis.__dslinterEcosystem = {\n${entries.join("\n")}\n};\n`;
}
