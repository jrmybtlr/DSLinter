import { hasVisiblePreview } from "./previewVisibility";

// Advisory only. A usable preview must stay interactive even when a check fires.
export function previewQuality(
  root: HTMLElement,
  values: Record<string, unknown>,
  minimums: Record<string, number> = {},
): string[] {
  const warnings: string[] = [];
  for (const [key, minimum] of Object.entries(minimums)) {
    const rows = values[key];
    if (Array.isArray(rows) && rows.length < minimum)
      warnings.push(
        `A source expression expects at least ${minimum} entries in ${key}. The preview has ${rows.length}.`,
      );
  }
  if (!hasVisiblePreview(root)) warnings.push("The preview has no visible content.");
  const text = root.innerText.slice(0, 16000);
  if (/\b(?:NaN|undefined|Invalid Date)\b|\[object Object\]/.test(text))
    warnings.push("The preview displays an invalid value. Check the sample props.");
  if ((text.match(/\bExample (?:item|value|text)\b/gi) ?? []).length >= 3)
    warnings.push("Several entries show generic placeholders. Consider adding sample data.");
  if (
    [...root.querySelectorAll("img")].some(
      (image) =>
        image.complete &&
        !image.naturalWidth &&
        image.getClientRects().length &&
        (!image.checkVisibility || image.checkVisibility({ visibilityProperty: true })),
    )
  )
    warnings.push("An image failed to load. Check its source.");
  const doc = root.ownerDocument;
  if (doc.documentElement.scrollWidth > doc.documentElement.clientWidth + 2)
    warnings.push("Content extends beyond the frame. Widen the preview or scroll horizontally.");
  return warnings.slice(0, 5);
}
