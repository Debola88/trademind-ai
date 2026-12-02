"use client";

import Link from "next/link";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, MoreHorizontal, type LucideIcon } from "lucide-react";
import { cn } from "./button";

// One button that opens a short list of actions, used wherever a row would
// otherwise carry several buttons side by side. Items either link somewhere
// (href) or run something (onSelect); groups are separated by a rule.

export type ActionItem = {
  label: string;
  /** A short line under the label saying what the action does. */
  description?: string;
  icon: LucideIcon;
  href?: string;
  onSelect?: () => void;
  /** "danger" for actions that delete or cannot be undone. */
  tone?: "default" | "danger";
  disabled?: boolean;
};

const itemClass =
  "group flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-white/[0.06]";

function ItemBody({ item }: { item: ActionItem }) {
  const Icon = item.icon;
  const danger = item.tone === "danger";
  return (
    <>
      <span
        className={cn(
          "mt-px grid h-7 w-7 shrink-0 place-items-center rounded-md border",
          danger ? "border-rose-400/20 bg-rose-400/10 text-rose-300" : "border-white/10 bg-white/[0.03] text-zinc-300 group-data-[highlighted]:text-brand-200",
        )}
        aria-hidden="true"
      >
        <Icon size={14} strokeWidth={1.8} />
      </span>
      <span className="min-w-0">
        <span className={cn("block text-[12px] font-medium", danger ? "text-rose-200" : "text-zinc-100")}>{item.label}</span>
        {item.description && <span className="mt-0.5 block text-[11px] leading-4 text-zinc-500">{item.description}</span>}
      </span>
    </>
  );
}

export function ActionMenu({
  groups,
  label = "Actions",
  iconOnly = false,
  triggerClassName,
  align = "end",
}: {
  /** Each inner list is one group; empty groups are left out. */
  groups: ActionItem[][];
  /** The trigger's text, or its accessible name when iconOnly. */
  label?: string;
  /** A compact "…" trigger, for toolbars and tight rows. */
  iconOnly?: boolean;
  triggerClassName?: string;
  align?: "start" | "end";
}) {
  const visible = groups.filter((group) => group.length > 0);

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label={iconOnly ? label : undefined}
        className={cn(
          "group/trigger",
          iconOnly
            ? "grid h-8 w-8 place-items-center rounded-full text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 data-[state=open]:bg-white/[0.08] data-[state=open]:text-zinc-100"
            : "inline-flex h-8 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] pl-3.5 pr-2.5 text-[12px] font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.06] data-[state=open]:border-brand-300/40 data-[state=open]:bg-brand-300/10 data-[state=open]:text-brand-100",
          "outline-none focus-visible:ring-2 focus-visible:ring-brand-400",
          triggerClassName,
        )}
      >
        {iconOnly ? (
          <MoreHorizontal size={15} />
        ) : (
          <>
            {label}
            <ChevronDown size={13} className="text-zinc-500 transition-transform duration-150 group-data-[state=open]/trigger:rotate-180" aria-hidden="true" />
          </>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={6}
          collisionPadding={12}
          className="action-menu z-50 w-[min(18rem,calc(100vw-24px))] rounded-xl border border-white/10 bg-[#0d0f13]/95 p-1.5 text-left shadow-[0_18px_50px_-12px_rgba(0,0,0,0.8)] backdrop-blur-md"
        >
          {visible.map((group, index) => (
            <DropdownMenu.Group key={index}>
              {index > 0 && <DropdownMenu.Separator className="mx-1 my-1.5 h-px bg-white/[0.07]" />}
              {group.map((item) =>
                item.href && !item.disabled ? (
                  <DropdownMenu.Item key={item.label} asChild className={itemClass}>
                    <Link href={item.href}>
                      <ItemBody item={item} />
                    </Link>
                  </DropdownMenu.Item>
                ) : (
                  <DropdownMenu.Item key={item.label} disabled={item.disabled} onSelect={item.onSelect} className={itemClass}>
                    <ItemBody item={item} />
                  </DropdownMenu.Item>
                ),
              )}
            </DropdownMenu.Group>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
