/**
 * Libraries whose components crash without app-level setup (a router, a query client, a
 * store). When the preview app depends on one, the preview host registers a lazy loader on
 * `globalThis.__dslinterEcosystem`; a framework runtime supplies the library's setup only after
 * a mount fails with that library's missing-context signature, so components that never touch
 * it (or bring their own router) render exactly as before.
 */
export type EcosystemId = "react-router" | "tanstack-query" | "pinia" | "vue-router" | "vue-i18n";

type Signature = { label: string; framework: "react" | "vue"; match: RegExp; conflict?: RegExp };

export const ECOSYSTEM: Record<EcosystemId, Signature> = {
  "react-router": {
    label: "MemoryRouter",
    framework: "react",
    match:
      /may be used only in the context of a <Router>|property 'basename'|reading 'basename'|useNavigate\(\) may be used|<Link> outside a <Router>/,
    conflict: /You cannot render a <Router> inside another <Router>/,
  },
  "tanstack-query": {
    label: "QueryClientProvider",
    framework: "react",
    match: /No QueryClient set/,
  },
  pinia: {
    label: "Pinia",
    framework: "vue",
    match: /getActivePinia|no active Pinia/i,
  },
  "vue-router": {
    label: "Vue Router (memory history)",
    framework: "vue",
    match:
      /injection "Symbol\((?:route location|router|router view location)\)" not found|Failed to resolve component: Router(?:Link|View)|reading '(?:currentRoute|resolve)'/,
  },
  "vue-i18n": {
    label: "vue-i18n",
    framework: "vue",
    match:
      /Need to install with `app\.use` function|Must be called at the top of a `setup` function|\$t is not a function|reading '\$t'/,
  },
};

export type EcosystemLoaders = Partial<Record<EcosystemId, () => Promise<Record<string, any>>>>;

export function ecosystemLoaders(): EcosystemLoaders {
  return (globalThis as { __dslinterEcosystem?: EcosystemLoaders }).__dslinterEcosystem || {};
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The available library whose missing setup explains this failure, if any. */
export function missingEcosystem(
  error: unknown,
  framework: "react" | "vue",
  active: readonly EcosystemId[],
  loaders: EcosystemLoaders = ecosystemLoaders(),
): EcosystemId | undefined {
  const message = messageOf(error);
  return (Object.keys(ECOSYSTEM) as EcosystemId[]).find(
    (id) =>
      ECOSYSTEM[id].framework === framework &&
      !active.includes(id) &&
      loaders[id] !== undefined &&
      ECOSYSTEM[id].match.test(message),
  );
}

/** A supplied library that conflicts with setup the component brings itself. */
export function conflictingEcosystem(
  error: unknown,
  active: readonly EcosystemId[],
): EcosystemId | undefined {
  const message = messageOf(error);
  return active.find((id) => ECOSYSTEM[id].conflict?.test(message));
}

export function ecosystemLabels(active: readonly EcosystemId[]): string[] {
  return active.map((id) => ECOSYSTEM[id].label);
}
