/**
 * Generated sample props travel as JSON in the report, so values JSON cannot carry are
 * encoded as markers and revived in the preview frame: `{ $dslinter: "date", value }` becomes a
 * `Date`, and `{ $dslinter: "fn", returns }` becomes a stub that render props can call.
 */
export type SampleMarker =
  | { $dslinter: "date"; value: string }
  | { $dslinter: "fn"; returns?: unknown; label?: boolean };

export function isSampleMarker(value: unknown): value is SampleMarker {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    ((value as SampleMarker).$dslinter === "date" || (value as SampleMarker).$dslinter === "fn")
  );
}

const LABEL_KEYS = ["label", "name", "title", "text", "value", "id"];

/** A readable label for a render prop's argument (`renderItem(item)` shows `item.label`). */
export function labelFor(argument: unknown): string {
  if (typeof argument === "string" || typeof argument === "number") return String(argument);
  if (argument && typeof argument === "object")
    for (const key of LABEL_KEYS) {
      const value = (argument as Record<string, unknown>)[key];
      if (typeof value === "string" || typeof value === "number") return String(value);
    }
  return "Example";
}

export function reviveSamples<T>(value: T): T {
  if (Array.isArray(value)) {
    const next = value.map(reviveSamples);
    return (next.some((item, index) => item !== value[index]) ? next : value) as T;
  }
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype)
    return value;
  if (isSampleMarker(value)) {
    if (value.$dslinter === "date") return new Date(value.value) as T;
    const { returns, label } = value;
    return ((...args: unknown[]) => (label ? labelFor(args[0]) : reviveSamples(returns))) as T;
  }
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    next[key] = reviveSamples(item);
    if (next[key] !== item) changed = true;
  }
  return (changed ? next : value) as T;
}
