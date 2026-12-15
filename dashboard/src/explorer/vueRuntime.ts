import { createApp, h, shallowRef, nextTick, Suspense, type App, type Component } from "vue";
import type { CatalogComponent } from "../types/report";
import type { DemoNode } from "./recipes";
import type { FrameworkMount, PreviewAdapter } from "./protocol";
import { isMissingInjectionWarning, contextRequirement } from "./providerRecovery";
import {
  ECOSYSTEM,
  ecosystemLabels,
  ecosystemLoaders,
  missingEcosystem,
  type EcosystemId,
} from "./ecosystem";

type Install = (app: App) => void | Promise<void>;

async function ecosystemInstall(id: EcosystemId): Promise<Install> {
  const library = await ecosystemLoaders()[id]!();
  if (id === "pinia")
    return (app) => {
      const pinia = library.createPinia();
      app.use(pinia);
      library.setActivePinia?.(pinia);
    };
  if (id === "vue-router")
    return async (app) => {
      const router = library.createRouter({
        history: library.createMemoryHistory(),
        routes: [{ path: "/:pathMatch(.*)*", component: { render: () => null } }],
      });
      app.use(router);
      await router.push("/");
      await router.isReady();
    };
  return (app) => {
    app.use(
      library.createI18n({
        legacy: false,
        globalInjection: true,
        locale: "en",
        missingWarn: false,
        fallbackWarn: false,
        messages: { en: {} },
      }),
    );
  };
}

/** Mounts, supplying a declared library's setup when the failure shows it is missing. */
export async function mount(
  ...args: Parameters<typeof mountWith> extends [...infer Rest, unknown] ? Rest : never
): Promise<FrameworkMount> {
  const active: EcosystemId[] = [];
  const setup: MountSetup = { installs: [], suspense: false };
  for (;;) {
    try {
      const session = await mountWith(...args, setup);
      const environment = [
        ...ecosystemLabels(active),
        ...(setup.suspense ? ["<Suspense> for async setup"] : []),
      ];
      return environment.length ? { ...session, environment } : session;
    } catch (error) {
      if (error instanceof NeedsSuspense && !setup.suspense) {
        setup.suspense = true;
        continue;
      }
      const missing = missingEcosystem(error, "vue", active);
      if (!missing) throw error;
      active.push(missing);
      setup.installs.push(await ecosystemInstall(missing));
    }
  }
}

type MountSetup = { installs: Install[]; suspense: boolean };

/** An async setup() renders nothing outside <Suspense>; the mount is retried inside one. */
class NeedsSuspense extends Error {}
const ASYNC_SETUP_WARNING = /setup function returned a promise, but no <Suspense> boundary/;
/** How long an async setup may take before the preview is judged without it. */
const SUSPENSE_TIMEOUT = 5000;

/** Unresolved router components only warn; they are failures when a router is available. */
function isEcosystemWarning(message: string): boolean {
  return Object.values(ECOSYSTEM).some(
    (signature) => signature.framework === "vue" && signature.match.test(message),
  );
}

function isPreviewDefinition(value: unknown): value is {
  component: Component;
  decorate?: Component;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { __dslinterPreview?: unknown }).__dslinterPreview === true &&
    "component" in value
  );
}

/** Vue warnings that say why a component rendered nothing; shown with an empty preview. */
const EXPLAINING_WARNING =
  /^(?:Missing required prop|Invalid prop|Component is missing template|Component <[^>]+>: setup function returned a promise)/;

async function mountWith(
  container: HTMLElement,
  tree: DemoNode | string,
  components: Record<string, any>,
  component: CatalogComponent,
  initialValues: Record<string, unknown>,
  adapter: PreviewAdapter,
  emit: (event: string, value: unknown) => void,
  override: Component | undefined,
  { installs: environment, suspense }: MountSetup,
): Promise<FrameworkMount> {
  let asyncSetup = false;
  let resolveSuspense: () => void = () => {};
  const suspended = new Promise<void>((resolve) => (resolveSuspense = resolve));
  const values = shallowRef(initialValues);
  let failure: Error | undefined;
  let mounting = true;
  let updating = false;
  function render(node: DemoNode | string): any {
    if (typeof node === "string") return node;
    const type = components[node.name] || node.name;
    const target = type === components[component.name] && node.target !== false;
    const props: Record<string, any> = { ...node.props, ...(target ? values.value : {}) };
    const slots: Record<string, () => any> = {};
    if (target) {
      for (const model of new Set([
        ...(component.preview.models || []),
        ...["modelValue", "value", "checked", "open"].filter((name) => name in props),
      ])) {
        props[`onUpdate:${model}`] = (value: unknown) => {
          values.value = { ...values.value, [model]: value };
          emit(`update:${model}`, value);
        };
      }
      for (const event of component.preview.emits || []) {
        const name = "on" + event.charAt(0).toUpperCase() + event.slice(1);
        props[name] ||= (value: unknown) => emit(event, value);
      }
      for (const name of component.preview.slots || []) {
        if (name === "default" && node.children?.some((child) => typeof child !== "string"))
          continue;
        slots[name] = () => String(values.value[`slot:${name}`] ?? `Example ${name}`);
      }
      for (const name of Object.keys(props)) if (name.startsWith("slot:")) delete props[name];
    }
    const defaultChildren = node.children?.filter(
      (child) => typeof child === "string" || !child.slot,
    );
    for (const child of node.children || []) {
      if (typeof child !== "string" && child.slot)
        slots[child.slot] = () =>
          target && values.value[`slot:${child.slot}`] !== undefined
            ? String(values.value[`slot:${child.slot}`])
            : child.children?.map(render);
    }
    if (defaultChildren?.length && !slots.default)
      slots.default = () => defaultChildren.map(render);
    if (typeof type === "string") return h(type, props, node.children?.map(render));
    return h(type, props, slots);
  }
  function content(): any {
    if (isPreviewDefinition(override)) {
      const node = h(override.component, values.value);
      return override.decorate ? h(override.decorate, { node }) : node;
    }
    return override ? h(override, values.value) : render(tree);
  }
  const app = createApp({
    render: () =>
      suspense
        ? h(Suspense, { onResolve: () => resolveSuspense() }, { default: content })
        : content(),
  });
  function capture(error: unknown): void {
    if (!failure || contextRequirement(error))
      failure = error instanceof Error ? error : new Error(String(error));
    if (!mounting && !updating) emit("preview:error", failure.message);
  }
  try {
    // Framework hosts such as Nuxt install their app instance and plugins first.
    await (
      globalThis as { __dslinterVueSetup?: (app: unknown) => Promise<void> }
    ).__dslinterVueSetup?.(app);
    // Supplied library setup runs first so the consumer's own setup can replace it.
    for (const install of environment) await install(app);
    adapter.vue?.setup?.(app);
    const previousError = app.config.errorHandler;
    const previousWarning = app.config.warnHandler;
    app.config.errorHandler = (error, instance, info) => {
      capture(error);
      previousError?.(error, instance, info);
    };
    app.config.warnHandler = (message, instance, trace) => {
      if (!suspense && ASYNC_SETUP_WARNING.test(message)) asyncSetup = true;
      if (EXPLAINING_WARNING.test(message) && !ASYNC_SETUP_WARNING.test(message))
        (globalThis as { __dslinterWarnings?: string[] }).__dslinterWarnings?.push(message);
      if (
        isMissingInjectionWarning(message) ||
        (isEcosystemWarning(message) && missingEcosystem(message, "vue", []) !== undefined)
      )
        capture(new Error(message));
      if (previousWarning) previousWarning(message, instance, trace);
      else if (!isMissingInjectionWarning(message)) console.warn(`[Vue warn]: ${message}${trace}`);
    };
    app.mount(container);
    await nextTick();
    if (asyncSetup) throw new NeedsSuspense("The component has an async setup()");
    if (suspense)
      await Promise.race([
        suspended,
        new Promise<void>((resolve) => setTimeout(resolve, SUSPENSE_TIMEOUT)),
      ]);
    if (failure) throw failure;
    mounting = false;
    return {
      async update(next) {
        updating = true;
        try {
          values.value = { ...values.value, ...next };
          await nextTick();
          if (failure) throw failure;
        } finally {
          updating = false;
        }
      },
      unmount() {
        app.unmount();
      },
    };
  } catch (error) {
    app.unmount();
    throw error;
  }
}
