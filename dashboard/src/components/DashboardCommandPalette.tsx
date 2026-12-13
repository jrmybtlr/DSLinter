import { useCallback, useEffect } from "react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command";

import type { HashRoute } from "../shell/hashRoute";
import { useDashboardTheme } from "../shell/DashboardTheme";

type Props = {
  catalogEntries: { name: string; label: string }[];
  onNavigate: (next: HashRoute) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function eventTargetIsEditable(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function DashboardCommandPalette({ catalogEntries, onNavigate, open, onOpenChange }: Props) {
  const { resolvedTheme } = useDashboardTheme();
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key !== "k") return;
      if (!open && eventTargetIsEditable(e.target)) return;
      e.preventDefault();
      onOpenChange(!open);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Jump to"
      description="Search components and views"
      theme={resolvedTheme}
    >
      <CommandInput placeholder="Search components…" />
      <CommandList>
        <CommandEmpty>No matches.</CommandEmpty>
        <CommandGroup heading="Explore">
          <CommandItem
            value="governance explore overview"
            onSelect={() => {
              onNavigate({ view: "governance" });
              close();
            }}
          >
            Governance
          </CommandItem>
          <CommandItem
            value="catalog all components inventory"
            onSelect={() => {
              onNavigate({ view: "catalog" });
              close();
            }}
          >
            All components
          </CommandItem>
        </CommandGroup>
        {catalogEntries.length > 0 ? (
          <CommandGroup heading="Components">
            {catalogEntries.map(({ name, label }) => (
              <CommandItem
                key={name}
                value={`${name} ${label}`}
                onSelect={() => {
                  onNavigate({ view: "component", componentId: name });
                  close();
                }}
              >
                {label}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        <CommandGroup heading="System">
          <CommandItem
            value="tokens design system colors"
            onSelect={() => {
              onNavigate({ view: "tokens" });
              close();
            }}
          >
            Design tokens
          </CommandItem>
          <CommandItem
            value="mcp agents ai claude cursor setup tools"
            onSelect={() => {
              onNavigate({ view: "mcp" });
              close();
            }}
          >
            MCP for agents
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
