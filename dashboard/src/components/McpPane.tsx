import { useState, type ReactNode } from "react";
import {
  MCP_PROMPTS,
  MCP_RESOURCES,
  MCP_TOOL_GROUPS,
  MCP_TOOLS,
  type McpToolGroup,
} from "../mcp/toolCatalog";
import { Button } from "./ui/button";

type Client = { id: string; label: string; file?: string; note: string; code: string };

const SERVER_JSON = `"dslinter": {
      "command": "npx",
      "args": ["dslinter", "mcp"]
    }`;

export const MCP_CLIENTS: Client[] = [
  {
    id: "claude-code",
    label: "Claude Code",
    note: "Run once in the repository root. --scope project writes .mcp.json so the whole team gets the server.",
    code: "claude mcp add --scope project dslinter -- npx dslinter mcp",
  },
  {
    id: "cursor",
    label: "Cursor",
    file: ".cursor/mcp.json",
    note: "Add to the project's Cursor config, then enable dslinter under Settings → MCP.",
    code: `{
  "mcpServers": {
    ${SERVER_JSON}
  }
}`,
  },
  {
    id: "vscode",
    label: "VS Code",
    file: ".vscode/mcp.json",
    note: "VS Code uses a top-level servers key. Start the server from the file's code lens or the MCP: List Servers command.",
    code: `{
  "servers": {
    "dslinter": {
      "type": "stdio",
      "command": "npx",
      "args": ["dslinter", "mcp"]
    }
  }
}`,
  },
  {
    id: "claude-desktop",
    label: "Claude Desktop",
    file: "claude_desktop_config.json",
    note: "Desktop apps don't start in your repository, so pass the path to scan.",
    code: `{
  "mcpServers": {
    "dslinter": {
      "command": "npx",
      "args": ["dslinter", "mcp", "/path/to/your/repo"]
    }
  }
}`,
  },
];

const WORKFLOWS = [
  {
    title: "Build UI with your design system",
    steps: [
      "dslinter_get_agent_context for scores, top components and dos/don'ts",
      "dslinter_get_catalog with a query before creating a new component",
      "dslinter_get_component for props, variants and real example JSX",
    ],
  },
  {
    title: "Verify an edit",
    steps: [
      "dslinter_check_paths with the files that changed (fresh: true after big edits)",
      "Treat error findings as blockers and warnings as should-fix",
      "dslinter_suggest_fix for deprecated components, hardcoded colors and a11y rules",
    ],
  },
  {
    title: "Fix failing previews",
    steps: [
      "dslinter_check_previews renders every preview headlessly (or run npx dslinter check); browsing here records results too",
      "dslinter_failing_previews lists the failures and the setup each one needs",
      'dslinter_write_preview_fixture for failures with setup_action "fixture", then make the sample data realistic',
    ],
  },
];

const ENVIRONMENT = [
  [
    "DSLINTER_SCAN_ROOT",
    "Repository to scan (default: the path argument or the current directory)",
  ],
  ["DSLINTER_REPORT_PATH", "Report file to read instead of the default in the tool cache"],
  [
    "DSLINTER_MCP_DEV_URL",
    "Running scanner to read live reports from (default http://127.0.0.1:7878)",
  ],
  ["DSLINTER_MCP_TTL_MS", "How long a loaded report is reused before rescanning (default 60000)"],
];

function CodeBlock({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="relative mt-3 rounded-md border border-border bg-muted/40">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="absolute top-2 right-2 h-7 px-2 text-xs"
        onClick={copy}
        aria-label={`Copy ${label}`}
      >
        {copied ? "Copied" : "Copy"}
      </Button>
      <pre className="overflow-x-auto p-4 pr-20 text-sm leading-relaxed">
        <code className="font-mono text-foreground">{code}</code>
      </pre>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card p-6">
      <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
      {children}
    </section>
  );
}

/** How to connect an agent to `dslinter mcp`, and what it can call. */
export function McpPane() {
  const [clientId, setClientId] = useState(MCP_CLIENTS[0].id);
  const client = MCP_CLIENTS.find((item) => item.id === clientId) ?? MCP_CLIENTS[0];
  const groups = Object.keys(MCP_TOOL_GROUPS) as McpToolGroup[];

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-muted/40">
      <header className="border-b border-border bg-card px-8 py-6">
        <h1 className="text-lg font-semibold tracking-tight text-foreground">MCP</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          <span className="font-mono">npx dslinter mcp</span> gives coding agents the same catalog,
          findings and previews you see here, so they reuse your components, follow your tokens and
          check their own edits.
        </p>
      </header>

      <div className="flex w-full max-w-5xl flex-col gap-6 px-8 py-8">
        <Section title="1. Connect your agent">
          <div role="tablist" aria-label="Agent client" className="mt-4 flex flex-wrap gap-2">
            {MCP_CLIENTS.map((item) => (
              <Button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={item.id === client.id}
                variant={item.id === client.id ? "default" : "outline"}
                size="sm"
                onClick={() => setClientId(item.id)}
              >
                {item.label}
              </Button>
            ))}
          </div>
          <div role="tabpanel" className="mt-4">
            <p className="text-sm text-muted-foreground">
              {client.file ? (
                <>
                  In <span className="font-mono text-foreground">{client.file}</span>:{" "}
                </>
              ) : null}
              {client.note}
            </p>
            <CodeBlock code={client.code} label={`${client.label} setup`} />
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Like <span className="font-mono">npx dslinter</span>, the server scans the folder it
            starts in, so your agent should launch it from your project folder. It reads the same
            report as this explorer: keep <span className="font-mono">npx dslinter</span> running
            for live results; otherwise it scans on demand. Check the setup with{" "}
            <span className="font-mono">npx dslinter mcp --self-test</span>.
          </p>
        </Section>

        <Section title="2. Common workflows">
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {WORKFLOWS.map((workflow) => (
              <div key={workflow.title} className="rounded-md border border-border p-4">
                <h3 className="text-sm font-medium text-foreground">{workflow.title}</h3>
                <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-sm text-muted-foreground">
                  {workflow.steps.map((step) => {
                    const [tool, ...rest] = step.split(" ");
                    return (
                      <li key={step}>
                        {tool.startsWith("dslinter_") ? (
                          <>
                            <span className="font-mono break-all text-foreground">{tool}</span>{" "}
                            {rest.join(" ")}
                          </>
                        ) : (
                          step
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
          </div>
        </Section>

        <Section title={`3. Tools (${MCP_TOOLS.length})`}>
          {groups.map((group) => (
            <div key={group} className="mt-5">
              <h3 className="text-sm font-medium text-foreground">
                {MCP_TOOL_GROUPS[group].title}
              </h3>
              <p className="text-sm text-muted-foreground">{MCP_TOOL_GROUPS[group].summary}</p>
              <dl className="mt-3 divide-y divide-border rounded-md border border-border">
                {MCP_TOOLS.filter((tool) => tool.group === group).map((tool) => (
                  <div key={tool.name} className="grid gap-1 p-3 md:grid-cols-[18rem_1fr] md:gap-4">
                    <dt className="min-w-0">
                      <span className="font-mono text-sm break-all text-foreground">
                        {tool.name}
                      </span>
                      {tool.args ? (
                        <span className="block font-mono text-xs text-muted-foreground">
                          {tool.args}
                        </span>
                      ) : null}
                    </dt>
                    <dd className="text-sm text-muted-foreground">{tool.description}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </Section>

        <Section title="Resources and prompts">
          <dl className="mt-3 divide-y divide-border rounded-md border border-border">
            {[
              ...MCP_RESOURCES.map((item) => ({ key: item.uri, text: item.description })),
              ...MCP_PROMPTS.map((item) => ({
                key: `prompt: ${item.name}`,
                text: item.description,
              })),
            ].map((item) => (
              <div key={item.key} className="grid gap-1 p-3 md:grid-cols-[18rem_1fr] md:gap-4">
                <dt className="font-mono text-sm break-all text-foreground">{item.key}</dt>
                <dd className="text-sm text-muted-foreground">{item.text}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section title="Environment variables">
          <dl className="mt-3 divide-y divide-border rounded-md border border-border">
            {ENVIRONMENT.map(([name, text]) => (
              <div key={name} className="grid gap-1 p-3 md:grid-cols-[18rem_1fr] md:gap-4">
                <dt className="font-mono text-sm text-foreground">{name}</dt>
                <dd className="text-sm text-muted-foreground">{text}</dd>
              </div>
            ))}
          </dl>
        </Section>
      </div>
    </div>
  );
}
