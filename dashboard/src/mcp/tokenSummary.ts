import { recommendedCandidates } from "../report/tokenCandidates";
import type { CssTokenCategory, WorkspaceReport } from "../types/report";
import { normalizeOnePath } from "./normalize-paths";

export type TokenSummaryEntry = {
  name: string;
  category: CssTokenCategory;
  value: string;
  reference_count: number;
  unused: boolean;
};

export function tokenSummary(
  report: WorkspaceReport,
  category?: CssTokenCategory,
  candidateLimit?: number,
) {
  const css = report.css_tokens;
  const unusedSet = new Set(css?.unused_tokens ?? []);
  const usage = new Map((css?.usage_by_token ?? []).map((u) => [u.name, u.reference_count]));
  const tokens: TokenSummaryEntry[] = (css?.definitions ?? [])
    .filter((d) => !category || d.category === category)
    .map((d) => ({
      name: d.name,
      category: d.category,
      value: d.value,
      reference_count: usage.get(d.name) ?? 0,
      unused: unusedSet.has(d.name),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Light and dark definitions can share a single unused variable.
  const unused = category ? new Set(tokens.filter((t) => t.unused).map((t) => t.name)) : unusedSet;
  const summary = { tokens, unused_count: unused.size };
  if (!candidateLimit) return summary;

  const ranked = recommendedCandidates(report.token_candidates)
    .filter((c) => !category || c.category === category)
    .sort(
      (a, b) =>
        b.reference_count - a.reference_count ||
        b.file_count - a.file_count ||
        a.value.localeCompare(b.value),
    );
  const candidates = ranked.slice(0, candidateLimit).map(({ files: _files, ...candidate }) => ({
    ...candidate,
    locations: candidate.locations.map(({ path, line }) => ({
      path: normalizeOnePath(path, report.root),
      line,
    })),
  }));
  return { ...summary, candidate_count: ranked.length, candidates };
}
