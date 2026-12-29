"use client";

import { useState } from "react";
import { requestFile } from "../knowledge-base/api";
import { useAction } from "../knowledge-base/use-api";

export function ExportMenu({
  path,
  executionId,
  baselineRunId,
}: {
  path: string;
  executionId: string;
  baselineRunId: string;
}) {
  const [open, setOpen] = useState(false);
  const action = useAction();

  function download(format: "json" | "csv") {
    setOpen(false);
    void action.run(format, async () => {
      const params = new URLSearchParams({ format, baselineRunId });
      const file = await requestFile(`${path}/export?${params}`);
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `experiment-${executionId}.${format}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return `${format.toUpperCase()} download started.`;
    });
  }

  return (
    <div
      className="menu-anchor"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <button
        className="button"
        type="button"
        aria-expanded={open}
        disabled={!!action.pending}
        // Safari does not focus a clicked button, which the blur handler relies on.
        onClick={(event) => {
          event.currentTarget.focus();
          setOpen(!open);
        }}
      >
        {action.pending ? "Preparing…" : "Export"}
      </button>
      {open && (
        // Keeps focus on the trigger until the click lands, so the menu stays open for it.
        <div className="menu" onMouseDown={(event) => event.preventDefault()}>
          <button type="button" onClick={() => download("json")}>
            Export JSON
          </button>
          <button type="button" onClick={() => download("csv")}>
            Export CSV
          </button>
        </div>
      )}
    </div>
  );
}
