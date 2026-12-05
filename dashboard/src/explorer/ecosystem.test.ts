import { expect, it } from "vitest";
import { conflictingEcosystem, missingEcosystem } from "./ecosystem";

const loaders = {
  "react-router": async () => ({}),
  "tanstack-query": async () => ({}),
  pinia: async () => ({}),
  "vue-router": async () => ({}),
};

it("names the declared library whose missing setup explains a failure", () => {
  expect(
    missingEcosystem(
      new Error("useLocation() may be used only in the context of a <Router> component."),
      "react",
      [],
      loaders,
    ),
  ).toBe("react-router");
  expect(
    missingEcosystem(
      new Error("No QueryClient set, use QueryClientProvider"),
      "react",
      [],
      loaders,
    ),
  ).toBe("tanstack-query");
  expect(
    missingEcosystem('injection "Symbol(route location)" not found.', "vue", [], loaders),
  ).toBe("vue-router");
  expect(missingEcosystem("Failed to resolve component: RouterLink", "vue", [], loaders)).toBe(
    "vue-router",
  );
  expect(
    missingEcosystem(
      new Error('"getActivePinia()" was called but there was no active Pinia'),
      "vue",
      [],
      loaders,
    ),
  ).toBe("pinia");
});

it("never supplies a library the app does not declare, or one already supplied", () => {
  expect(
    missingEcosystem(new Error("Need to install with `app.use` function"), "vue", [], loaders),
  ).toBeUndefined();
  expect(
    missingEcosystem(new Error("No QueryClient set"), "react", ["tanstack-query"], loaders),
  ).toBeUndefined();
  expect(missingEcosystem(new Error("No QueryClient set"), "vue", [], loaders)).toBeUndefined();
});

it("drops a supplied router when the component renders its own", () => {
  expect(
    conflictingEcosystem(new Error("You cannot render a <Router> inside another <Router>."), [
      "tanstack-query",
      "react-router",
    ]),
  ).toBe("react-router");
});
