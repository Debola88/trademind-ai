"use client";

import { ShieldCheck } from "lucide-react";
import { PanelTitle } from "./shared";

export function SettingsPage() {
  return (
    <div className="settings-layout">
      <section className="panel">
        <PanelTitle
          title="Data & safety"
          subtitle="Current prototype capabilities and limits"
        />
        <div className="settings-info">
          <span>Market data</span>
          <strong>Historical candles stored in PostgreSQL</strong>
        </div>
        <div className="settings-info">
          <span>AI inference</span>
          <strong>Not used for signals</strong>
        </div>
        <div className="settings-info">
          <span>Broker execution</span>
          <strong className="red">Disabled</strong>
        </div>
        <div className="settings-info">
          <span>Persistence</span>
          <strong>Trades in PostgreSQL; strategy and results in browser storage</strong>
        </div>
        <div className="notice-box">
          <ShieldCheck size={17} />
          <p>
            Market-data credentials are server-configured. Broker credentials,
            live order endpoints, and a hard maximum-drawdown stop are not part
            of this prototype.
          </p>
        </div>
      </section>
    </div>
  );
}
