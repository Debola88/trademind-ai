"use client";

import { FolderOpen, Trash2 } from "lucide-react";
import type { SavedStrategy } from "@/lib/tester/api";
import { SmallButton } from "../builder/controls";
import { PanelTitle } from "../pages/shared";
import { ActionMenu } from "../ui/action-menu";
import { useConfirm } from "../ui/confirm-dialog";

export function SavedStrategies({
  strategies,
  limit,
  currentId,
  busy,
  error,
  canSave,
  onSave,
  onSaveAsNew,
  onLoad,
  onDelete,
}: {
  strategies: SavedStrategy[] | null;
  limit: number | null;
  /** The saved strategy the editor is currently working on, if any. */
  currentId: string | null;
  busy: boolean;
  error: string | null;
  /** False while the strategy in the editor is invalid. */
  canSave: boolean;
  onSave: () => void;
  onSaveAsNew: () => void;
  onLoad: (strategy: SavedStrategy) => void;
  onDelete: (strategy: SavedStrategy) => void;
}) {
  const [confirm, confirmDialog] = useConfirm();

  const remove = async (strategy: SavedStrategy) => {
    const sure = await confirm({
      title: `Delete ${strategy.name}?`,
      body: "This cannot be undone. If it is running, the running copy carries on until you stop it in My Strategies.",
      confirmLabel: "Delete strategy",
      tone: "danger",
    });
    if (sure) onDelete(strategy);
  };
  const atLimit = limit !== null && strategies !== null && strategies.length >= limit;

  return (
    <section className="panel">
      {confirmDialog}
      <PanelTitle
        title="Saved strategies"
        subtitle={
          limit === null || limit >= 1000
            ? "Keep your strategies here and come back to them."
            : `Your plan keeps up to ${limit} saved strategies${strategies ? ` (${strategies.length} used)` : ""}.`
        }
        action={
          <div className="flex gap-2">
            {currentId && (
              <SmallButton onClick={onSave} disabled={busy || !canSave}>
                Save changes
              </SmallButton>
            )}
            <SmallButton onClick={onSaveAsNew} disabled={busy || !canSave || atLimit}>
              {currentId ? "Save as new" : "Save strategy"}
            </SmallButton>
          </div>
        }
      />
      {!canSave && <p className="micro-disclaimer">Fix the errors above before saving.</p>}
      {atLimit && <p className="micro-disclaimer">You have reached your plan&apos;s limit. Delete one to save another.</p>}
      {error && (
        <p role="alert" className="micro-disclaimer red">
          {error}
        </p>
      )}
      {strategies === null ? (
        <p className="micro-disclaimer">Loading…</p>
      ) : strategies.length === 0 ? (
        <p className="micro-disclaimer">Nothing saved yet.</p>
      ) : (
        <ul className="divide-y divide-zinc-800 text-xs">
          {strategies.map((strategy) => (
            <li key={strategy.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate text-zinc-100">
                {strategy.name}
                {strategy.id === currentId && <span className="ml-2 text-brand-300">(open)</span>}
                {strategy.locked && (
                  <span className="ml-2 rounded border border-brand-300/40 px-1 py-px font-mono text-[9px] font-semibold tracking-wider text-brand-300" title={strategy.locked}>
                    {strategy.planLocked ? "LOCKED" : "PRO"}
                  </span>
                )}
              </span>
              <span className="text-zinc-500">updated {strategy.updatedAt.slice(0, 10)}</span>
              <ActionMenu
                label={`Actions for ${strategy.name}`}
                iconOnly
                groups={[
                  [
                    { label: "Open", description: "Load it into the editor above", icon: FolderOpen, onSelect: () => onLoad(strategy), disabled: busy },
                  ],
                  [
                    {
                      label: "Delete",
                      description: "Remove it from your saved strategies",
                      icon: Trash2,
                      tone: "danger",
                      disabled: busy,
                      onSelect: () => void remove(strategy),
                    },
                  ],
                ]}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
