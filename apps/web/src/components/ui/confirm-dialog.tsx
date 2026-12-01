"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog";

export type ConfirmOptions = {
  title: string;
  /** What will happen, in one or two sentences. */
  body?: string;
  confirmLabel: string;
  /** "danger" for actions that delete, close or cannot be undone. */
  tone?: "default" | "danger";
};

/**
 * A styled replacement for window.confirm:
 *   const [confirm, confirmDialog] = useConfirm();
 *   if (!(await confirm({ title: "Close EUR/USD?", confirmLabel: "Close position", tone: "danger" }))) return;
 * and render {confirmDialog} once in the component.
 */
export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((answer: boolean) => void) | null>(null);

  const confirm = useCallback(
    (next: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setOptions(next);
      }),
    [],
  );

  const answer = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOptions(null);
  };

  const dialog = (
    <Dialog open={options !== null} onOpenChange={(open) => !open && answer(false)}>
      <DialogContent className="max-w-100">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{options?.title}</DialogTitle>
          {options?.body && <DialogDescription className="text-[12px] leading-5 text-zinc-400">{options.body}</DialogDescription>}
        </DialogHeader>
        <DialogFooter className="mt-4">
          <Button variant="ghost" size="sm" onClick={() => answer(false)}>Cancel</Button>
          <Button size="sm" variant={options?.tone === "danger" ? "destructive" : "default"} onClick={() => answer(true)} autoFocus>
            {options?.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return [confirm, dialog];
}
