"use client";

import { useState } from "react";
import type { StrategyReport } from "@trademind/shared/backtest/report";
import { Button } from "@/components/ui/button";
import type { CurvePoint } from "@/lib/tester/format";
import { downloadStrategyReportPdf, type ReportPdfDetails } from "@/lib/tester/export-report";

export function ReportDownload({
  report,
  details,
  curve,
}: {
  report: StrategyReport;
  details: ReportPdfDetails;
  curve: CurvePoint[];
}) {
  const [error, setError] = useState<string | null>(null);

  function download() {
    setError(null);
    try {
      downloadStrategyReportPdf(report, details, curve);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The PDF could not be created.");
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <Button size="sm" variant="outline" onClick={download}>
        Download PDF report
      </Button>
      {error && (
        <p role="alert" className="micro-disclaimer red">
          Could not download the report: {error}
        </p>
      )}
    </div>
  );
}
