"use client";

import { useEffect, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { validateStrategy, type StrategyDefinition } from "@trademind/shared/strategy-dsl/schema";
import { apiCall } from "@/lib/client/http";
import { useFeatures } from "@/lib/client/use-features";
import { testerApi } from "@/lib/tester/api";
import { PanelTitle } from "../pages/shared";
import { DescribeForm } from "./describe-form";
import { GuidedForm } from "./guided-form";
import { ReviewDraft, type Draft } from "./review-draft";
import type { Translation } from "./types";

const tabClass =
  "border-b-2 border-transparent px-1 pb-2 text-[12px] text-zinc-400 transition-colors hover:text-zinc-200 data-[state=active]:border-brand-300 data-[state=active]:text-zinc-100";

type Editing = { id: string; name: string; definition: StrategyDefinition };

/** The saved strategy named by ?edit=<id>, when changing one in words. */
function useStrategyToEdit() {
  const [state, setState] = useState<{ loading: boolean; editing: Editing | null; error: string }>({ loading: false, editing: null, error: "" });
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("edit");
    if (!id) return;
    setState({ loading: true, editing: null, error: "" });
    testerApi
      .listStrategies()
      .then(({ strategies }) => {
        const found = strategies.find((strategy) => strategy.id === id);
        // A Pro-only preset saved during a trial: its rules are withheld, so say why.
        if (found?.locked) throw new Error(found.locked);
        const checked = found ? validateStrategy(found.definition) : null;
        if (!found || !checked?.valid) throw new Error("That strategy could not be found.");
        setState({ loading: false, editing: { id, name: found.name, definition: checked.definition }, error: "" });
      })
      .catch((cause) => setState({ loading: false, editing: null, error: cause instanceof Error ? cause.message : "That strategy could not be loaded." }));
  }, []);
  return state;
}

/**
 * Three ways to create a strategy: describe it in words, answer six guided
 * questions, or build it rule by rule in the visual builder. The first two
 * end on the same review screen before anything is saved.
 *
 * With ?edit=<id> it changes a saved strategy in words instead: the review
 * shows what changed, and saving updates that strategy. A running strategy
 * keeps its current rules until its owner updates it from My strategies.
 */
export function NewStrategyPage() {
  const router = useRouter();
  const features = useFeatures();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [usage, setUsage] = useState<Translation["usage"] | null>(null);
  // A new translation or guided build replaces the review screen's state.
  const [draftVersion, setDraftVersion] = useState(0);
  const { loading: loadingEdit, editing, error: editError } = useStrategyToEdit();

  async function translate(text: string, existingDefinition?: StrategyDefinition) {
    setBusy(true);
    setError("");
    try {
      const result = await apiCall<Translation>("/api/strategies/translate", { method: "POST", body: { text, existingDefinition } });
      setUsage(result.usage);
      setDraft({ definition: result.definition, source: "words", translation: result, previous: existingDefinition });
      setDraftVersion((version) => version + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The description could not be translated.");
      if (existingDefinition) throw cause;
    } finally {
      setBusy(false);
    }
  }

  async function save(definition: StrategyDefinition, then: "test" | "list") {
    setSaving(true);
    setError("");
    try {
      const { strategy } = editing ? await testerApi.updateStrategy(editing.id, definition) : await testerApi.saveStrategy(definition);
      router.push(then === "test" ? `/tester?strategy=${strategy.id}` : "/strategies");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The strategy could not be saved.");
      setSaving(false);
    }
  }

  const wordsAvailable = features?.nlStrategy ?? false;

  const title = draft ? "Here is what we understood" : editing ? `Change “${editing.name}”` : "New strategy";
  const subtitle = draft
    ? editing
      ? "Check what changed. Nothing is saved until you choose to; a running strategy keeps its rules until you update it."
      : "Check every rule. Nothing is saved until you choose to."
    : editing
      ? "Describe the change in your own words."
      : "Choose how you would like to set it up. You can edit everything afterwards.";

  function body() {
    if (draft) {
      return (
        <div className="mt-4">
          {error && <p className="mb-3 text-[11px] text-rose-300" role="alert">{error}</p>}
          <ReviewDraft
            key={draftVersion}
            draft={draft}
            editing={Boolean(editing)}
            onChange={(definition) => setDraft((current) => (current ? { ...current, definition } : current))}
            onRefine={wordsAvailable ? (instruction) => translate(instruction, draft.definition) : undefined}
            refining={busy}
            onSave={save}
            saving={saving}
            onStartOver={() => {
              setDraft(null);
              setError("");
            }}
          />
        </div>
      );
    }
    if (loadingEdit) return <div className="mt-4 h-40 animate-pulse rounded-md bg-zinc-800/40" aria-label="Loading" />;
    if (editError) return <p className="mt-4 text-[12px] text-rose-300" role="alert">{editError}</p>;
    if (editing) {
      if (!features) return <div className="mt-4 h-40 animate-pulse rounded-md bg-zinc-800/40" aria-label="Loading" />;
      if (!wordsAvailable) return <p className="mt-4 text-[12px] text-zinc-400">Changing strategies in words is not available yet. Use <Link href={`/tester?strategy=${editing.id}`} className="text-brand-300 hover:underline">Edit &amp; test</Link> instead.</p>;
      return (
        <div className="mt-4">
          <DescribeForm editing={{ name: editing.name }} onSubmit={(text) => void translate(text, editing.definition).catch(() => {})} busy={busy} error={error} usage={usage} />
        </div>
      );
    }
    return null;
  }

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle title={title} subtitle={subtitle} action={<Link href="/strategies" className="secondary-button">Back to my strategies</Link>} />

        {draft || loadingEdit || editError || editing ? (
          body()
        ) : (
          <Tabs.Root defaultValue={wordsAvailable ? "words" : "guided"} key={String(wordsAvailable)} className="mt-4">
            <Tabs.List className="flex gap-5 border-b border-zinc-800" aria-label="How to create the strategy">
              {wordsAvailable && <Tabs.Trigger value="words" className={tabClass}>Describe it in words</Tabs.Trigger>}
              <Tabs.Trigger value="guided" className={tabClass}>Answer six questions</Tabs.Trigger>
              <Tabs.Trigger value="visual" className={tabClass}>Build it rule by rule</Tabs.Trigger>
            </Tabs.List>
            {wordsAvailable && (
              <Tabs.Content value="words" className="pt-4 focus:outline-none">
                <DescribeForm onSubmit={(text) => void translate(text)} busy={busy} error={error} usage={usage} />
              </Tabs.Content>
            )}
            <Tabs.Content value="guided" className="pt-4 focus:outline-none">
              <GuidedForm
                onBuilt={(definition) => {
                  setDraft({ definition, source: "guided" });
                  setDraftVersion((version) => version + 1);
                }}
              />
            </Tabs.Content>
            <Tabs.Content value="visual" className="pt-4 focus:outline-none">
              <p className="text-[12px] leading-6 text-zinc-300">
                The visual builder gives you every indicator, condition and exit, with the rules written out in plain sentences as you build.
              </p>
              <Link href="/tester" className="primary-button mt-3">Open the visual builder</Link>
            </Tabs.Content>
          </Tabs.Root>
        )}
      </section>
    </div>
  );
}
