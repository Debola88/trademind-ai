"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "./button";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  children,
  showClose = true,
  closeClassName,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  /** The × in the top-right corner (on by default). */
  showClose?: boolean;
  /** Placement of the ×, for a dialog without the usual padding. */
  closeClassName?: string;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-90 bg-zinc-950/80 backdrop-blur-sm data-[state=closed]:animate-out data-[state=open]:animate-in" />
      <DialogPrimitive.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-91 w-[calc(100vw-1.5rem)] max-w-135 max-h-[calc(100dvh-1.5rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-xl border border-zinc-700 bg-zinc-950 p-4 text-zinc-100 shadow-[0_24px_80px_rgba(2,6,23,0.7)] focus:outline-none sm:w-[calc(100vw-2rem)] sm:p-5",
          className,
        )}
        {...props}
      >
        {showClose && (
          // Sticky and zero-height: it stays in the corner while a long dialog scrolls, without taking space.
          <div className="sticky top-0 z-20 flex h-0 justify-end">
            <DialogPrimitive.Close
              aria-label="Close"
              className={cn(
                "-mt-2 -mr-2 inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-800 bg-zinc-950/90 text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-brand-300 sm:-mr-3 sm:-mt-3",
                closeClassName,
              )}
            >
              <X size={16} aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
        )}
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      // Right padding keeps titles clear of the close button.
      className={cn("flex flex-col space-y-2 pr-8 text-left", className)}
      {...props}
    />
  );
}

export const DialogTitle = DialogPrimitive.Title;
export const DialogDescription = DialogPrimitive.Description;

export function DialogFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  );
}
