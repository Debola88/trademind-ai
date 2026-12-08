"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { normalizeUsername, usernameProblem } from "@trademind/shared/community/rules";
import { communityApi } from "@/lib/client/community-api";

export type UsernameStatus = "empty" | "unchanged" | "checking" | "available" | "unavailable" | "error";

/**
 * A username box that says whether the name can be used while the user types:
 * the format rules at once, then (after a short pause) whether someone else
 * already has it. `current` is the user's own username, which is always fine.
 */
export function UsernameField({
  value,
  onChange,
  current,
  onStatus,
}: {
  value: string;
  onChange: (value: string) => void;
  current: string | null;
  onStatus: (status: UsernameStatus) => void;
}) {
  const [status, setStatus] = useState<UsernameStatus>("empty");
  const [message, setMessage] = useState("");
  const name = normalizeUsername(value);
  const ruleProblem = name ? usernameProblem(name) : null;

  useEffect(() => {
    let next: UsernameStatus;
    if (!name) next = "empty";
    else if (ruleProblem) next = "unavailable";
    else if (name === current) next = "unchanged";
    else next = "checking";
    setStatus(next);
    setMessage(ruleProblem ?? "");
    onStatus(next);
    if (next !== "checking") return;

    // Wait for a pause in typing, and drop answers to names no longer in the box.
    const controller = new AbortController();
    const timer = setTimeout(() => {
      communityApi
        .checkUsername(name, controller.signal)
        .then((result) => {
          const outcome: UsernameStatus = result.available ? "available" : "unavailable";
          setStatus(outcome);
          setMessage(result.problem ?? "");
          onStatus(outcome);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setStatus("error");
          setMessage("Could not check this name. You can still try saving it.");
          onStatus("error");
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // onStatus is left out on purpose: a parent passing a new function each
    // render must not restart the check.
  }, [name, current, ruleProblem]);

  const hint =
    status === "available" ? `@${name} is available.`
      : status === "unchanged" ? "This is your current username."
        : status === "checking" ? "Checking…"
          : message || "3–20 lowercase letters, numbers and underscores.";
  const tone = status === "unavailable" || status === "error" ? "text-rose-300" : status === "available" ? "text-emerald-300" : "text-zinc-500";

  return (
    <label className="block text-[11px] text-zinc-300">
      Username
      <span className="mt-1 flex h-9 items-center rounded-md border border-zinc-700 bg-zinc-950/80 pl-3 pr-2 focus-within:ring-2 focus-within:ring-brand-400">
        <span className="font-mono text-sm text-zinc-500">@</span>
        <input
          value={value}
          onChange={(event) => onChange(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20))}
          className="h-full min-w-0 flex-1 bg-transparent px-1 font-mono text-sm text-zinc-100 outline-none"
          placeholder="ada_fx"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={status === "unavailable"}
          aria-describedby="username-hint"
        />
        {status === "checking" && <Loader2 size={14} className="animate-spin text-zinc-500" aria-hidden="true" />}
        {status === "available" && <Check size={14} className="text-emerald-400" aria-hidden="true" />}
        {status === "unavailable" && <X size={14} className="text-rose-400" aria-hidden="true" />}
      </span>
      <span id="username-hint" role="status" aria-live="polite" className={`mt-1 block ${tone}`}>{hint}</span>
    </label>
  );
}

/** Whether a form may be submitted with this username status. */
export const usernameUsable = (status: UsernameStatus) => status === "available" || status === "unchanged" || status === "error";
