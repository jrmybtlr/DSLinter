import type { TokenCandidateSummary } from "../types/report";

export const candidateGroups: { key: keyof TokenCandidateSummary; title: string }[] = [
  { key: "colors", title: "Hardcoded colors" },
  { key: "arbitrary_classes", title: "Arbitrary Tailwind classes" },
  { key: "inline_styles", title: "Inline styles" },
];

export function recommendedCandidates(summary?: TokenCandidateSummary) {
  return candidateGroups.flatMap(({ key }) =>
    (summary?.[key] ?? []).filter((candidate) => candidate.recommended),
  );
}
