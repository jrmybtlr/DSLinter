import * as React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { CatalogComponent } from "../types/report";
import type { DemoNode } from "./recipes";
import type { FrameworkMount, PreviewAdapter } from "./protocol";
import { contextRequirement } from "./providerRecovery";
import {
  conflictingEcosystem,
  ecosystemLabels,
  ecosystemLoaders,
  missingEcosystem,
  type EcosystemId,
} from "./ecosystem";

type Wrapper = (child: React.ReactNode) => React.ReactNode;

async function ecosystemWrapper(id: EcosystemId): Promise<Wrapper> {
  const library = await ecosystemLoaders()[id]!();
  if (id === "react-router")
    return (child) => React.createElement(library.MemoryRouter, null, child);
  const client = new library.QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return (child) => React.createElement(library.QueryClientProvider, { client }, child);
}

/** Mounts, supplying a declared library's setup when the failure shows it is missing. */
export async function mount(
  ...args: Parameters<typeof mountWith> extends [...infer Rest, unknown] ? Rest : never
): Promise<FrameworkMount> {
  const active: EcosystemId[] = [];
  const wrappers = new Map<EcosystemId, Wrapper>();
  for (;;) {
    try {
      const session = await mountWith(...args, [...wrappers.values()]);
      return active.length ? { ...session, environment: ecosystemLabels(active) } : session;
    } catch (error) {
      const conflict = conflictingEcosystem(error, active);
      if (conflict) {
        active.splice(active.indexOf(conflict), 1);
        wrappers.delete(conflict);
        continue;
      }
      const missing = missingEcosystem(error, "react", active);
      if (!missing) throw error;
      active.push(missing);
      wrappers.set(missing, await ecosystemWrapper(missing));
    }
  }
}

function isPreviewDefinition(value: unknown): value is {
  component: React.ElementType;
  decorate?: React.ComponentType<{ node: React.ReactNode }>;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { __dslinterPreview?: unknown }).__dslinterPreview === true &&
    "component" in value
  );
}

async function mountWith(
  container: HTMLElement,
  tree: DemoNode | string,
  components: Record<string, any>,
  component: CatalogComponent,
  initialValues: Record<string, unknown>,
  adapter: PreviewAdapter,
  emit: (event: string, value: unknown) => void,
  override: any,
  environment: Wrapper[],
): Promise<FrameworkMount> {
  let mounting = true;
  let updating = false;
  const root = createRoot(container, {
    onCaughtError(error, info) {
      if (!contextRequirement(error)) console.error(error, info.componentStack);
    },
  });
  let update: (values: Record<string, unknown>) => void = () => {};
  let failure: Error | undefined;
  class Boundary extends React.Component<{ children: React.ReactNode }, { error: boolean }> {
    state = { error: false };
    static getDerivedStateFromError() {
      return { error: true };
    }
    componentDidCatch(error: Error) {
      failure = error;
      if (!mounting && !updating) emit("preview:error", error.message);
    }
    render() {
      return this.state.error ? null : this.props.children;
    }
  }
  function Demo() {
    const [values, setValues] = React.useState(initialValues);
    update = (next) => setValues((current) => ({ ...current, ...next }));
    function render(node: DemoNode | string, key: number | string): React.ReactNode {
      if (typeof node === "string") return node;
      const type = components[node.name] || node.name;
      const target = type === components[component.name] && node.target !== false;
      const props: Record<string, any> = { ...node.props, ...(target ? values : {}), key };
      if (target) {
        for (const [event, prop] of [
          ["onValueChange", "value"],
          ["onCheckedChange", "checked"],
          ["onOpenChange", "open"],
        ]) {
          if (props[prop] === undefined && !component.preview.declared_props.includes(event))
            continue;
          const callback = props[event];
          props[event] = (value: unknown) => {
            // A change reported while the preview first mounts is the component settling, not the
            // user: a Radix submenu shown open reports onOpenChange(false) as its parent menu
            // takes focus. Keep the sampled value so the example shows what it was built to show.
            if (mounting) return;
            setValues((current) => ({ ...current, [prop]: value }));
            emit(event, value);
            if (typeof callback === "function") callback(value);
          };
        }
        const change = props.onChange;
        props.onChange = (event: any) => {
          const value =
            event?.target?.type === "checkbox" ? event.target.checked : event?.target?.value;
          setValues((current) => ({
            ...current,
            [event?.target?.type === "checkbox" ? "checked" : "value"]: value,
          }));
          emit("onChange", value);
          if (typeof change === "function") change(event);
        };
        for (const name of new Set([
          "onClick",
          ...component.preview.declared_props.filter((name) => /^on[A-Z]/.test(name)),
        ])) {
          if (props[name]) continue;
          props[name] = (...args: unknown[]) =>
            emit(
              name,
              args.filter(
                (arg) => arg == null || ["string", "boolean", "number"].includes(typeof arg),
              ),
            );
        }
      }
      const composed = node.children?.some((child) => typeof child !== "string");
      const children =
        target && !composed && typeof values.children === "string"
          ? [values.children]
          : node.children;
      return React.createElement(
        type,
        props,
        ...(children || []).map((child, index) => render(child, `${key}.${index}`)),
      );
    }
    let child: React.ReactNode;
    if (isPreviewDefinition(override)) {
      const node = React.createElement(override.component, values);
      child = override.decorate ? React.createElement(override.decorate, { node }) : node;
    } else if (override?.PlaygroundPreview)
      child = React.createElement(override.PlaygroundPreview, { values });
    else child = override ? React.createElement(override, values) : render(tree, "root");
    const wrapped = adapter.react?.wrap ? (adapter.react.wrap(child) as React.ReactNode) : child;
    // Library setup sits outside the consumer wrap so a consumer provider stays nearest.
    return environment.reduce<React.ReactNode>((node, wrap) => wrap(node), wrapped);
  }
  try {
    flushSync(() => root.render(React.createElement(Boundary, null, React.createElement(Demo))));
    if (failure) throw failure;
    mounting = false;
    return {
      update(values) {
        updating = true;
        try {
          flushSync(() => update(values));
          if (failure) throw failure;
        } finally {
          updating = false;
        }
      },
      unmount() {
        root.unmount();
      },
    };
  } catch (error) {
    root.unmount();
    throw error;
  }
}
