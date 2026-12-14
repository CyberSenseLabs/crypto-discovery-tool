"use client";

import { useState } from "react";

/** A labelled, copyable block of monospaced text. */
export function CopyBlock({
  label,
  value,
  multiline = false,
}: {
  label: string;
  value: string;
  multiline?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-4">
        <span className="text-sm font-semibold">{label}</span>
        <button
          type="button"
          onClick={copy}
          className="rounded-sm border border-line px-2.5 py-1 text-xs text-muted hover:border-muted hover:text-foreground"
        >
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
          <span className="sr-only"> {label}</span>
        </button>
      </div>
      {multiline ? (
        <pre
          tabIndex={0}
          className="max-h-64 overflow-auto border border-line bg-ink p-3 font-mono text-xs leading-relaxed"
        >
          {value}
        </pre>
      ) : (
        <code className="block overflow-x-auto border border-line bg-ink px-3 py-2 font-mono text-sm whitespace-nowrap">
          {value}
        </code>
      )}
    </div>
  );
}
