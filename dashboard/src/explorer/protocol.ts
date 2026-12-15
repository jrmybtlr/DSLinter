import type { CatalogComponent, LintFinding } from "../types/report";

export const PREVIEW_PROTOCOL = "dslinter-preview-v1";
export const MAX_PREVIEW_MESSAGE = 2000;
export type PreviewProvenance = "override" | "usage" | "recipe" | "generated";
export type PreviewCommand = {
  protocol: typeof PREVIEW_PROTOCOL;
  type: "mount" | "update" | "unmount" | "scan-a11y";
  component?: CatalogComponent;
  catalog?: CatalogComponent[];
  values?: Record<string, unknown>;
  explicitKeys?: string[];
  compact?: boolean;
  theme?: "light" | "dark";
  requestId?: string;
};
export type PreviewResponse = {
  protocol: typeof PREVIEW_PROTOCOL;
  type: "ready" | "rendered" | "error" | "event" | "resize" | "a11y" | "quality";
  warnings?: string[];
  provenance?: PreviewProvenance;
  message?: string;
  failurePhase?: "connect" | "render" | "update";
  attempts?: string[];
  revealedValues?: Record<string, string | number | boolean | string[] | number[]>;
  suppliedProviders?: import("../types/report").ProviderCandidate[];
  contextDiagnostic?: import("./providerRecovery").ContextDiagnostic;
  adapterExample?: string;
  setupAction?: "notification" | "fixture";
  /** Why the last empty attempt was empty: nothing was rendered, or what rendered is hidden. */
  emptyReason?: "nothing" | "hidden";
  /** Framework warnings logged while the preview mounted, such as a missing required prop. */
  warnings?: string[];
  /** Summaries of the props the last render attempt passed, keyed by prop name. */
  attemptedProps?: Record<string, string>;
  event?: string;
  value?: unknown;
  snippet?: string;
  substitutedContext?: boolean;
  /** Library setup supplied automatically, such as a memory router. */
  environment?: string[];
  synthetic?: boolean;
  styles?: string[];
  controls?: import("../types/controls").PlaygroundControl[];
  values?: Record<string, string | number | boolean>;
  height?: number;
  requestId?: string;
  findings?: LintFinding[];
};

export type PreviewAdapter = {
  styles?: string[];
  fixtures?: Record<string, Record<string, unknown>>;
  previews?: Record<string, unknown>;
  react?: { wrap?: (children: any) => any };
  vue?: { setup?: (app: any) => void };
  pageProps?: Record<string, unknown>;
};

export type FrameworkMount = {
  update: (props: Record<string, unknown>) => void | Promise<void>;
  unmount: () => void;
  /** Library setup (router, query client, store) supplied for this mount. */
  environment?: string[];
};
