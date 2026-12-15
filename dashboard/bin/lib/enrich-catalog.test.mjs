import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { enrichCatalog } from "./enrich-catalog.mjs";

function project(source, framework = "react") {
  const root = mkdtempSync(join(tmpdir(), "dslinter-metadata-"));
  mkdirSync(join(root, "src"));
  symlinkSync(resolve("node_modules"), join(root, "node_modules"));
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        jsx: "react-jsx",
        strict: true,
        module: "ESNext",
        moduleResolution: "bundler",
        skipLibCheck: true,
      },
      include: ["src"],
    }),
  );
  const rel = framework === "vue" ? "src/Example.vue" : "src/Example.tsx";
  writeFileSync(join(root, rel), source);
  const component = {
    id: `${rel}#default`,
    name: "Example",
    framework,
    preview: {
      id: "Example",
      rel_path: rel,
      export_name: "default",
      declared_props: [],
    },
    usages: [],
    bindings: {},
    dependencies: [],
  };
  return { root, report: { components: [component] }, component };
}

describe("catalog metadata", () => {
  it("generates bounded object and array fixtures for default React exports", () => {
    const { root, report, component } = project(
      "export default function Example({ user }: { user: { name: string; email: string; roles: string[]; age: number } }) { return <div>{user.name}</div> }",
    );
    expect(enrichCatalog(report, root)).toBe(true);
    expect(component.preview.declared_prop_kinds.user).toBe("object");
    const user = component.preview.sample_props.user;
    expect(user).toEqual({
      name: expect.stringMatching(/^[A-Z][\w'-]+ [A-Z][\w'-]+/),
      email: expect.stringMatching(/@example\.test$/),
      roles: ["Admin", "Editor", "Viewer"],
      age: 34,
    });
    // Seeded: the same props always produce the same people.
    enrichCatalog(report, root);
    expect(component.preview.sample_props.user).toEqual(user);
  });

  it("resolves paths from report.root when the scan was asked for a folder inside it", () => {
    const { root, report, component } = project(
      "export default function Example({ label }: { label: string }) { return <div>{label}</div> }",
    );
    report.root = root;
    enrichCatalog(report, join(root, "src"));
    expect(component.metadata_error).toBeUndefined();
    expect(component.preview.declared_prop_kinds.label).toBe("string");
  });

  it("uses Vue compiler metadata for slots, models, emits and required data", () => {
    const { root, report, component } = project(
      `<script setup lang="ts">
      defineProps<{ user: { name: string } }>();
      defineModel<string>();
      defineEmits<{ change: [value: string] }>();
      defineSlots<{ default(): unknown; footer(): unknown }>();
      </script><template><slot/><slot name="footer"/></template>`,
      "vue",
    );
    enrichCatalog(report, root);
    expect(component.metadata_error).toBeUndefined();
    expect(component.preview.slots).toEqual(["default", "footer"]);
    expect(component.preview.models).toEqual(["modelValue"]);
    expect(component.preview.emits).toContain("change");
    expect(component.preview.sample_props.user).toEqual({
      name: expect.stringMatching(/^[A-Z][\w'-]+ [A-Z]/),
    });
    writeFileSync(
      join(root, "src/Page.vue"),
      '<script setup>import Example from "./Example.vue";</script>\n<template><Example><template #footer>Saved footer</template></Example></template>',
    );
    component.example_source = { path: "src/Page.vue", line: 2 };
    component.bindings = { Example: component.id };
    enrichCatalog(report, root);
    expect(component.preview.example_tree.children[0]).toMatchObject({
      name: "template",
      slot: "footer",
      children: [{ type: "text", value: "Saved footer" }],
    });
  });
  it("samples defineModel values so a model the template reads is never undefined", () => {
    const { root, report, component } = project(
      `<script setup lang="ts">
      const scene = defineModel<{ activity: string; zoom: number }>("scene", { required: true });
      const index = defineModel<number>("index", { required: true });
      const open = defineModel("open", { type: Boolean });
      defineProps<{ items: { name: string }[] }>();
      </script><template><p v-if="open">{{ items[index].name }} {{ scene.activity }}</p></template>`,
      "vue",
    );
    enrichCatalog(report, root);
    expect(component.metadata_error).toBeUndefined();
    expect(component.preview.models).toEqual(["scene", "index", "open"]);
    expect(component.preview.declared_prop_kinds.open).toBe("boolean");
    expect(component.preview.sample_props).toMatchObject({
      scene: { activity: expect.any(String), zoom: expect.any(Number) },
      index: expect.any(Number),
      open: false,
      items: expect.any(Array),
    });
  });

  it("names template conditions that only internal state can satisfy", () => {
    const { root, report, component } = project(
      `<script setup lang="ts">
      const props = defineProps<{ active: boolean }>();
      const swarm = computed(() => props.active && isNight());
      </script><template><Teleport to="body"><div :class="active && 'on'"><canvas v-if="swarm && ready" />
      <p v-if="active">shown by a prop</p></div></Teleport></template>`,
      "vue",
    );
    enrichCatalog(report, root);
    expect(component.metadata_error).toBeUndefined();
    expect(component.preview.render_gates).toEqual(["swarm && ready"]);
  });

  it("samples a key of the constant map that a string prop indexes", () => {
    const vue = project(
      `<script setup lang="ts">
      const ICONS = { sunny: [".#."], rain: ["#.#"] } as const;
      const props = defineProps<{ id: string; label: string }>();
      const rows = computed(() => ICONS[props.id as keyof typeof ICONS] ?? []);
      </script><template><svg v-if="rows.length">{{ LABELS[label] }}</svg></template>`,
      "vue",
    );
    enrichCatalog(vue.report, vue.root);
    expect(vue.component.metadata_error).toBeUndefined();
    expect(vue.component.preview.sample_props.id).toBe("sunny");
    // An unknown map (not in scope) leaves the generated value alone.
    expect(vue.component.preview.sample_props.label).not.toBe("sunny");
    const react = project(
      "const NAMES: Record<string, string> = {}; const COLORS = { red: '#f00', blue: '#00f' };\n" +
        "export default function Example({ tone, name }: { tone: string; name: string }) { return <i style={{ color: COLORS[tone as 'red'] }}>{NAMES[name]}</i> }",
    );
    enrichCatalog(react.report, react.root);
    expect(react.component.preview.sample_props.tone).toBe("red");
    // A Record<string, …> has no written-out keys to choose from.
    expect(react.component.preview.sample_props.name).toEqual(expect.any(String));
  });

  it("infers props when the root tsconfig only references app projects", () => {
    const { root, report, component } = project(
      "export default function Example({label}: {label: string}) { return <button>{label}</button> }",
    );
    writeFileSync(
      join(root, "tsconfig.json"),
      JSON.stringify({
        files: [],
        references: [{ path: "./tsconfig.app.json" }],
      }),
    );
    writeFileSync(
      join(root, "tsconfig.app.json"),
      JSON.stringify({
        compilerOptions: { jsx: "react-jsx" },
        include: ["src"],
      }),
    );
    enrichCatalog(report, root);
    expect(component.preview.sample_props.label).toEqual(expect.stringMatching(/^[A-Z]\w+/));
    expect(component.preview.native_element).toBe("button");
  });

  it("reads model controls from a Vue component exported through a plain module", () => {
    const { root, report, component } = project(
      "declare const Primitive: new <T>() => { $props: { modelValue?: T | T[]; disabled?: boolean } }; export default Primitive;",
    );
    component.framework = "vue";
    enrichCatalog(report, root);
    expect(component.metadata_error).toBeUndefined();
    expect(component.preview.models).toEqual(["modelValue"]);
    expect(component.preview.declared_prop_kinds.modelValue).toBe("string");
    expect(component.preview.declared_prop_kinds.disabled).toBe("boolean");
  });
});

it("preserves structured arrays and source-backed visibility/import metadata", () => {
  const { root, report, component } = project(`import { Circle as Glyph } from 'lucide-react';
    export default function Example({items, canShow = false, open = false}: {items: {title:string; href:string}[]; canShow?:boolean; open?:boolean}) {
      if (!canShow) return null;
      return <div><Glyph />{items.map(item=><span>{item.title}</span>)}</div>
    }`);
  component.example_source = { path: "src/Example.tsx", line: 2 };
  enrichCatalog(report, root);
  expect(component.preview.declared_prop_kinds.items).toBe("object");
  const items = component.preview.sample_props.items;
  expect(items).toHaveLength(3);
  for (const item of items) expect(item).toEqual({ title: expect.any(String), href: "#" });
  expect(new Set(items.map((item) => item.title)).size).toBe(3);
  expect(component.preview.visibility_props).toEqual(["canShow"]);
  expect(component.preview.source_imports.Glyph).toEqual({
    specifier: "lucide-react",
    importer: "src/Example.tsx",
    export_name: "Circle",
  });
});

it("infers Vue template visibility guards without enabling unrelated flags", () => {
  const { root, report, component } = project(
    '<script setup lang="ts">defineProps<{ visible?: boolean; disabled?: boolean }>();</script><template><span v-if="visible">Content</span></template>',
    "vue",
  );
  enrichCatalog(report, root);
  expect(component.preview.visibility_props).toEqual(["visible"]);
  expect(component.preview.visibility_values).toEqual({ visible: true });
});

it("resolves Nuxt aliases through referenced tsconfigs and builds realistic list rows", () => {
  const { root, report, component } = project(
    `<script setup lang="ts">
    import type { HourlySnapshot } from '~/types/weather'
    defineProps<{ hours: HourlySnapshot[]; previewHour?: number | null }>()
    </script><template><ol><li v-for="hour in hours" :key="hour.time">{{ hour.temperature }}</li></ol></template>`,
    "vue",
  );
  mkdirSync(join(root, "src/types"));
  mkdirSync(join(root, ".nuxt"));
  writeFileSync(
    join(root, "src/types/weather.ts"),
    "export interface HourlySnapshot { time: string; temperature: number; precipChance: number | null; isDay?: boolean; observed?: Date }",
  );
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({
      files: [],
      references: [{ path: "./.nuxt/tsconfig.app.json" }],
    }),
  );
  writeFileSync(
    join(root, ".nuxt/tsconfig.app.json"),
    JSON.stringify({
      compilerOptions: { strict: true, paths: { "~/*": ["../src/*"] } },
      include: ["../src/**/*"],
    }),
  );
  enrichCatalog(report, root);
  expect(component.metadata_error).toBeUndefined();
  const hours = component.preview.sample_props.hours;
  expect(hours).toHaveLength(3);
  expect(hours[0]).toEqual({
    time: "2025-06-02T09:00:00",
    temperature: 18,
    precipChance: 30,
    isDay: true,
    observed: { $dslinter: "date", value: "2025-06-02T09:00:00.000Z" },
  });
  expect(new Set(hours.map((hour) => hour.time)).size).toBe(3);
  expect(component.preview.sample_props.previewHour).toBeUndefined();
});

it("samples optional collections but leaves optional flags and error state alone", () => {
  const { root, report, component } = project(
    `<script setup lang="ts">
    defineProps<{ items?: { label: string }[]; tags?: string[]; errors?: string[]; compact?: boolean; note?: string }>()
    </script><template><ul><li v-for="item in items">{{ item.label }}</li></ul></template>`,
    "vue",
  );
  enrichCatalog(report, root);
  expect(component.preview.sample_props).toEqual({
    items: [
      { label: expect.any(String) },
      { label: expect.any(String) },
      { label: expect.any(String) },
    ],
    tags: ["Design", "Engineering", "Research"],
  });
});

it("reads runtime defineProps declarations, including PropType casts", () => {
  const { root, report, component } = project(
    `<script setup lang="ts">
    import type { PropType } from 'vue'
    defineProps({
      rows: { type: Array as PropType<{ name: string; createdAt: string }[]>, required: true },
      heading: { type: String, required: true },
      size: { type: String as PropType<'sm' | 'lg'>, default: 'sm' },
      count: Number,
    })
    </script><template><h2>{{ heading }}</h2></template>`,
    "vue",
  );
  enrichCatalog(report, root);
  expect(component.metadata_error).toBeUndefined();
  expect(component.preview.declared_props).toEqual(["rows", "heading", "size", "count"]);
  expect(component.preview.declared_prop_kinds).toMatchObject({
    rows: "object",
    heading: "string",
    size: "string",
    count: "number",
  });
  expect(component.preview.declared_prop_options.size).toEqual(
    expect.arrayContaining(["sm", "lg"]),
  );
  expect(component.preview.declared_prop_defaults.size).toBe("sm");
  expect(component.preview.sample_props.heading).toEqual(expect.any(String));
  expect(component.preview.sample_props.heading).not.toMatch(/^Example/);
  expect(component.preview.sample_props.rows[1]).toEqual({
    name: expect.stringMatching(/^[A-Z][\w'-]+ [A-Z]/),
    createdAt: "2025-06-02T10:00:00",
  });
  expect(component.preview.sample_props.count).toBeUndefined();
});

it("treats template guards on data props as reveal candidates, but not loading or error", () => {
  const { root, report, component } = project(
    `<script setup lang="ts">
    defineProps<{ count?: number; summary?: string; loading?: boolean; error?: string }>()
    </script><template>
      <p v-if="loading">Loading</p>
      <p v-else-if="error">{{ error }}</p>
      <section v-else-if="count && summary">{{ summary }}</section>
    </template>`,
    "vue",
  );
  enrichCatalog(report, root);
  expect(component.preview.visibility_props).toEqual(["count", "summary"]);
  expect(component.preview.visibility_values).toEqual({
    count: expect.any(Number),
    summary: "Example summary",
  });
});

describe("values JSON cannot carry", () => {
  it("encodes Date props and render props as markers the preview frame revives", () => {
    const { root, report, component } = project(
      `import type { ReactNode } from "react";
      type Item = { id: string; label: string };
      export default function Example(props: { startsAt: Date; items: Item[]; renderItem: (item: Item) => ReactNode; getCount: (item: Item) => number; onSelect: (item: Item) => void }) { return null }`,
    );
    enrichCatalog(report, root);
    const samples = component.preview.sample_props;
    expect(samples.startsAt).toEqual({ $dslinter: "date", value: "2025-06-02T09:00:00.000Z" });
    expect(samples.renderItem).toEqual({ $dslinter: "fn", label: true });
    expect(samples.getCount).toEqual({ $dslinter: "fn", returns: expect.any(Number) });
    expect(samples.onSelect).toBeUndefined();
  });

  it("samples number | string as a number and the first variant of a union props type", () => {
    const { root, report, component } = project(
      `type Props = { kind: "user"; user: { name: string }; amount: number | string } | { kind: "team"; team: { title: string } };
      export default function Example(props: Props) { return null }`,
    );
    enrichCatalog(report, root);
    expect(component.preview.sample_props).toEqual({
      kind: "user",
      user: { name: expect.any(String) },
      amount: expect.any(Number),
    });
  });

  it("samples Vue generic components through their constraint", () => {
    const { root, report, component } = project(
      `<script setup lang="ts" generic="T extends { id: string; label: string }, K = string">
      defineProps<{ items: T[]; selected: K }>();
      </script><template><ul><li v-for="item in items">{{ item.label }}</li></ul></template>`,
      "vue",
    );
    enrichCatalog(report, root);
    expect(component.metadata_error).toBeUndefined();
    expect(component.preview.sample_props.items).toHaveLength(3);
    expect(component.preview.sample_props.items[0]).toEqual({
      id: "example-1",
      label: expect.any(String),
    });
    expect(typeof component.preview.sample_props.selected).toBe("string");
  });

  it("reads Options API props from defineComponent", () => {
    const { root, report, component } = project(
      `<script lang="ts">
      import { defineComponent, type PropType } from "vue";
      export default defineComponent({
        props: { user: { type: Object as PropType<{ name: string }>, required: true }, count: { type: Number, required: true } },
      });
      </script><template><p>{{ user.name }} {{ count }}</p></template>`,
      "vue",
    );
    enrichCatalog(report, root);
    expect(component.metadata_error).toBeUndefined();
    expect(component.preview.declared_props).toEqual(["user", "count"]);
    expect(component.preview.sample_props).toEqual({
      user: { name: expect.any(String) },
      count: expect.any(Number),
    });
  });
});

it("keeps chart labels and series aligned and respects declared status choices", () => {
  const { root, report, component } = project(
    `export default function Example(props: {
      months: string[];
      visitors: number[];
      rows: { status: "paid" | "refunded"; date: string }[];
    }) { return null }`,
  );
  enrichCatalog(report, root);
  const { months, visitors, rows } = component.preview.sample_props;
  expect(months).toEqual(["Jan", "Feb", "Mar"]);
  expect(visitors).toEqual([1240, 980, 1560]);
  expect(new Set(rows.map((row) => row.status))).toEqual(new Set(["paid", "refunded"]));
  expect(new Set(rows.map((row) => row.date)).size).toBe(3);
});

describe("context-aware dashboard samples", () => {
  it("balances invoice rows and preserves constrained fields", () => {
    const { root, report, component } = project(
      `export default function Example(props: { invoices: {
        number: string; subtotal: number; tax: number; total: number;
        issueDate: Date; due_date: string; status: "open" | "closed"; id: number;
      }[] }) { return null }`,
    );
    enrichCatalog(report, root);
    const { invoices } = component.preview.sample_props;
    expect(new Set(invoices.map((invoice) => invoice.number)).size).toBe(3);
    for (const invoice of invoices) {
      expect(invoice.number).toMatch(/^INV-/);
      expect(invoice.total).toBe(invoice.subtotal + invoice.tax);
      expect(invoice.issueDate.$dslinter).toBe("date");
      const issued = invoice.issueDate.value.slice(0, 10);
      expect(Date.parse(invoice.due_date) - Date.parse(issued)).toBe(30 * 86_400_000);
      expect(["open", "closed"]).toContain(invoice.status);
      expect(typeof invoice.id).toBe("number");
      expect(invoice.customer).toBeUndefined();
    }
  });

  it("uses the component name for generic Vue chart data", () => {
    const { root, report, component } = project(
      `<script setup lang="ts">
        defineProps<{ data: { label: string; value: number; conversions: number; conversionRate: number }[] }>()
      </script><template><div /></template>`,
      "vue",
    );
    component.name = "TrafficChart";
    enrichCatalog(report, root);
    const { data } = component.preview.sample_props;
    expect(data.map((point) => point.label)).toEqual(["Jan", "Feb", "Mar"]);
    for (const point of data) expect(point.conversionRate).toBe(point.conversions / point.value);
  });

  it("matches team roles and availability without changing unrelated collections", () => {
    const { root, report, component } = project(
      `export default function Example(props: {
        members: { department: string; jobTitle: string; status: string; isOnline: boolean }[];
        filters: { status: string }[];
      }) { return null }`,
    );
    enrichCatalog(report, root);
    const { members, filters } = component.preview.sample_props;
    expect(members[1]).toEqual({
      department: "Engineering",
      jobTitle: "Software Engineer",
      status: "Away",
      isOnline: false,
    });
    expect(filters[0]).toEqual({ status: "Active" });
  });
});

describe("structural preview inference", () => {
  it("uses the exported component's guards and keeps related values consistent", () => {
    const { root, report, component } = project(`
      function Other({ rows }) { return rows.length > 99 }
      export default function Example({ rows: lines, status, selectedId, amount }: {
        rows: { id: string; price: number; quantity: number; total: number }[];
        selectedId: string; amount: number; status: "draft" | "published";
        startDate: string; endDate: string; min: 5; max: 10; value: number;
      }) { return lines.length > 5 && status === "published" && <p>{amount.toFixed(2)}</p> }
    `);
    enrichCatalog(report, root);
    expect(component.metadata_error).toBeUndefined();
    const props = component.preview.sample_props;
    expect(props.rows).toHaveLength(6);
    expect(enrichCatalog(JSON.parse(JSON.stringify(report)), root)).toBe(false);
    expect(props.status).toBe("published");
    expect(props.rows.map((row) => row.id)).toContain(props.selectedId);
    for (const row of props.rows) expect(row.total).toBeCloseTo(row.price * row.quantity);
    expect(props.endDate > props.startDate).toBe(true);
    expect(props.value).toBe(10);
    expect(Number.isInteger(props.amount)).toBe(false);
  });

  it("reads Vue template guards and bounds indexed access without changing optional controls", () => {
    const { root, report, component } = project(
      `
      <script setup lang="ts">
        defineProps<{ labels: string[]; values: number[]; mode: string; compact?: boolean }>()
      </script>
      <template><div v-if="labels.length > 4 && mode === 'summary'">{{ values[99] }}</div></template>
    `,
      "vue",
    );
    enrichCatalog(report, root);
    expect(component.metadata_error).toBeUndefined();
    const props = component.preview.sample_props;
    expect(component.preview.sample_min_rows).toEqual({ labels: 5, values: 100 });
    expect(props.labels).toHaveLength(12);
    expect(props.values).toHaveLength(12);
    expect(props.mode).toBe("summary");
    expect(props.compact).toBeUndefined();
  });
});

it("keeps nullable tree roots acyclic and honors exact collection sizes", () => {
  const { root, report, component } = project(`
    export default function Example(props: { nodes: { id: number; parentId: number | null }[] }) {
      return props.nodes.length === 2 && <span>Pair</span>
    }
  `);
  enrichCatalog(report, root);
  expect(component.preview.sample_props.nodes).toEqual([
    { id: 1, parentId: null },
    { id: 2, parentId: 1 },
  ]);
});
