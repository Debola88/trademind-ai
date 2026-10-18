"use client";

import { ShieldCheck } from "lucide-react";
import { PanelTitle, cx } from "./shared";
import type { Signal } from "@/lib/trademind-types";
import { useState } from "react";

export function SettingsPage({ notify }: { notify: (v: string) => void }) {
  const [compact, setCompact] = useState(false),
    [alerts, setAlerts] = useState(true),
    [confirm, setConfirm] = useState(true);
  return (
    <div className="settings-layout">
      <section className="panel">
        <PanelTitle
          title="Workspace preferences"
          subtitle="Customize the local demo experience"
        />
        {[
          [
            "Compact data density",
            "Reduce spacing in tables and panels",
            compact,
            setCompact,
          ],
          [
            "Signal notifications",
            "Show in-app alerts for demo signals",
            alerts,
            setAlerts,
          ],
          [
            "Confirm paper orders",
            "Review order levels before simulated placement",
            confirm,
            setConfirm,
          ],
        ].map(([title, desc, value, handler]) => (
          <div className="rule-row" key={String(title)}>
            <div className="rule-copy">
              <strong>{String(title)}</strong>
              <span>{String(desc)}</span>
            </div>
            <button
              className={cx("toggle", value && "on")}
              onClick={() => {
                (handler as (v: boolean) => void)(!value);
                notify(`${String(title)} preference updated for this session.`);
              }}
            >
              <span />
            </button>
          </div>
        ))}
      </section>
      <section className="panel">
        <PanelTitle title="Data & safety" />
        <div className="settings-info">
          <span>Market data</span>
          <strong>Illustrative fixtures only</strong>
        </div>
        <div className="settings-info">
          <span>AI inference</span>
          <strong>Not connected</strong>
        </div>
        <div className="settings-info">
          <span>Broker execution</span>
          <strong className="red">Disabled</strong>
        </div>
        <div className="settings-info">
          <span>Persistence</span>
          <strong>In-memory session state</strong>
        </div>
        <button
          className="button secondary-button full-width"
          onClick={() =>
            notify(
              "No live data or broker credentials are stored by this prototype.",
            )
          }
        >
          <ShieldCheck size={15} /> Review safety status
        </button>
      </section>
    </div>
  );
}
