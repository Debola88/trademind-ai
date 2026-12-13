"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

/** The app's toasts (shadcn's Sonner), dressed to match the dark theme. */
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="dark"
      position="bottom-right"
      closeButton
      // A modal dialog switches page clicks off; the toast and its close button must still work above it.
      style={{ pointerEvents: "auto" }}
      toastOptions={{
        classNames: {
          toast: "!border !border-zinc-800 !bg-zinc-950 !text-zinc-100 !shadow-[0_12px_45px_rgba(0,0,0,0.45)] !text-[12px]",
          description: "!text-zinc-400",
          error: "!border-rose-400/30",
          success: "!border-emerald-500/30",
          closeButton: "!border-zinc-800 !bg-zinc-900 !text-zinc-400",
        },
      }}
      {...props}
    />
  );
}
