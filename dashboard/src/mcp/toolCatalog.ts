/**
 * Names and descriptions of everything the MCP server exposes. The server registers from this
 * list and the dashboard's MCP page renders it, so the docs cannot drift from the server.
 * Browser-safe: no Node imports.
 */

export type McpToolGroup = "context" | "verify" | "previews";

export type McpToolInfo = {
  name: string;
  group: McpToolGroup;
  description: string;
  /** Short argument summary for the docs page. */
  args?: string;
};

export const MCP_TOOL_GROUPS: Record<McpToolGroup, { title: string; summary: string }> = {
  context: {
    title: "Before writing UI",
    summary: "Ground the agent in the components, props and tokens this repository already uses.",
  },
  verify: {
    title: "After editing",
    summary: "Check changed files against governance rules and track drift from a baseline.",
  },
  previews: {
    title: "Previews",
    summary:
      "Check every component preview headlessly, find the ones that fail, and give them sample data.",
  },
};

export const MCP_TOOLS: McpToolInfo[] = [
  {
    name: "dslinter_get_agent_context",
    group: "context",
    args: "max_components?, format?",
    description:
      "Compact design-system context pack for LLM system prompts (scores, top components, policy, dos/donts).",
  },
  {
    name: "dslinter_get_catalog",
    group: "context",
    args: "query?, limit?",
    description:
      "List design-system components sorted by usage frequency, with import paths and flags.",
  },
  {
    name: "dslinter_get_component",
    group: "context",
    args: "name",
    description:
      "Full component spec: props, CVA variants, usage, findings, and example JSX from repo patterns.",
  },
  {
    name: "dslinter_get_usage_examples",
    group: "context",
    args: "component, limit?",
    description: "Real call sites and prop value frequencies for a component from repo usage data.",
  },
  {
    name: "dslinter_get_tokens",
    group: "context",
    args: "category?, candidate_limit?",
    description:
      "List CSS token definitions, usage and unused counts. Set candidate_limit (1–100) to include repeated hardcoded values ranked by usage, suggested replacements and source locations. The category filter applies to both lists.",
  },
  {
    name: "dslinter_get_policy",
    group: "context",
    description: "Effective governance policy from .dslinter.json snapshot and rule catalog.",
  },
  {
    name: "dslinter_scan",
    group: "verify",
    args: "fresh?",
    description:
      "Refresh or load the DSLinter workspace report. Returns governance scores and finding counts.",
  },
  {
    name: "dslinter_check_paths",
    group: "verify",
    args: "paths, fresh?",
    description: "Findings for specific file paths after agent edits (post-write verification).",
  },
  {
    name: "dslinter_get_findings",
    group: "verify",
    args: "component?, rule_prefix?, severity?, path?, limit?",
    description: "Filtered governance findings by component, rule prefix, severity, or path.",
  },
  {
    name: "dslinter_suggest_fix",
    group: "verify",
    args: "rule_id, path?, component?",
    description: "Heuristic fix suggestion for a rule id (deprecated components, tokens, a11y).",
  },
  {
    name: "dslinter_diff_since",
    group: "verify",
    args: "save_baseline?, fresh?",
    description:
      "Compare current governance scores/findings to saved MCP baseline (.dslinter/mcp-baseline.json).",
  },
  {
    name: "dslinter_failing_previews",
    group: "previews",
    args: "app?, limit?",
    description:
      "List components whose zero-config preview failed in the DSLinter explorer, with the error and the setup the explorer suggests. Counts are per component. A failure in any selected app takes precedence over a success. Each failing app is listed separately. Use dslinter_check_previews or open previews in `npx dslinter` to check remaining components.",
  },
  {
    name: "dslinter_check_previews",
    group: "previews",
    args: "components?, app?, limit?",
    description:
      "Render component previews in a headless browser (like `npx dslinter check`) and return which fail and why; results are saved for dslinter_failing_previews. Pass components to recheck a few after a fix: the whole catalog can take minutes. Needs Playwright in the project.",
  },
  {
    name: "dslinter_write_preview_fixture",
    group: "previews",
    args: "component",
    description:
      "Write a sample-data fixture for one component into its app's dslinter.preview.tsx (creating the file if needed), so its preview renders without stories. Values come from the scanned prop types and sample data; required props DSLinter cannot sample get TODO placeholders to fill in.",
  },
];

export const MCP_RESOURCES = [
  { uri: "dslinter://context", description: "Compact design-system agent context (markdown)" },
  { uri: "dslinter://catalog", description: "Component catalog sorted by usage" },
  { uri: "dslinter://component/{name}", description: "Single component spec by name" },
];

export const MCP_PROMPTS = [
  {
    name: "design-system-ui-task",
    description: "System prompt template for building UI with the repo design system.",
  },
];

export function mcpToolDescription(name: string): string {
  const tool = MCP_TOOLS.find((item) => item.name === name);
  if (!tool) throw new Error(`MCP tool ${name} is missing from toolCatalog.ts`);
  return tool.description;
}
