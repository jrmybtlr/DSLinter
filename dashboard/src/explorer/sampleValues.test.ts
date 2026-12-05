import { expect, it } from "vitest";
import { labelFor, reviveSamples } from "./sampleValues";

it("revives date and function markers at any depth", () => {
  const revived = reviveSamples({
    startsAt: { $dslinter: "date", value: "2025-06-02T09:00:00.000Z" },
    rows: [{ format: { $dslinter: "fn", returns: 3 } }],
    renderItem: { $dslinter: "fn", label: true },
    plain: { title: "Kept" },
  }) as Record<string, any>;
  expect(revived.startsAt).toBeInstanceOf(Date);
  expect(revived.startsAt.toISOString()).toBe("2025-06-02T09:00:00.000Z");
  expect(revived.rows[0].format()).toBe(3);
  expect(revived.renderItem({ id: "a", label: "First" })).toBe("First");
  expect(revived.plain).toEqual({ title: "Kept" });
});

it("leaves values without markers untouched", () => {
  const values = { title: "Same", items: [1, 2] };
  expect(reviveSamples(values)).toBe(values);
});

it("labels render prop arguments readably", () => {
  expect(labelFor({ name: "Ada" })).toBe("Ada");
  expect(labelFor(4)).toBe("4");
  expect(labelFor(undefined)).toBe("Example");
});
