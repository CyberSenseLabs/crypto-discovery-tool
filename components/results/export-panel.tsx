"use client";

import { useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { buildCbom, exportFileName, type Cbom } from "@/lib/cbom/build";
import type { ScanState } from "@/lib/scan/state";

type Kind = "json" | "xlsx";

interface Download {
  fileName: string;
  sha256: string;
}

const KINDS: Record<Kind, { button: string; label: string; extension: string; type: string }> = {
  json: {
    button: "Download CBOM (CycloneDX JSON)",
    label: "CBOM",
    extension: "cdx.json",
    type: "application/vnd.cyclonedx+json",
  },
  xlsx: {
    button: "Download Excel workbook",
    label: "Excel workbook",
    extension: "xlsx",
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
};

/**
 * Builds both exports in the browser from the scan held in this tab. The CBOM is
 * built once per scan, so the JSON file and the workbook describe the same object,
 * and it is checked against the CycloneDX schema before anything is downloaded.
 */
export function ExportPanel({ scan }: { scan: ScanState }) {
  const built = useRef<{ scan: ScanState; bom: Cbom; at: Date } | null>(null);
  const [busy, setBusy] = useState<Kind | null>(null);
  const [problems, setProblems] = useState<string[] | null>(null);
  const [downloads, setDownloads] = useState<Partial<Record<Kind, Download>>>({});

  async function download(kind: Kind) {
    setBusy(kind);
    setProblems(null);
    try {
      // Loaded on demand: the schema and the workbook writer are not needed to view results.
      const [{ validateCbom, sha256Hex }, { downloadBytes }] = await Promise.all([
        import("@/lib/cbom/validate"),
        import("@/lib/export/download"),
      ]);

      if (built.current?.scan !== scan) {
        const at = new Date();
        built.current = { scan, at, bom: buildCbom(scan, { uuid: crypto.randomUUID(), timestamp: at }) };
      }
      const { bom, at } = built.current;

      const check = validateCbom(bom);
      if (!check.valid) {
        setProblems(check.errors);
        return;
      }

      const bytes =
        kind === "json"
          ? new TextEncoder().encode(JSON.stringify(bom, null, 2))
          : (await import("@/lib/export/xlsx")).buildWorkbook(bom);
      const fileName = exportFileName(scan.accountId, at, KINDS[kind].extension);
      const sha256 = await sha256Hex(bytes);
      downloadBytes(bytes, fileName, KINDS[kind].type);
      setDownloads((current) => ({ ...current, [kind]: { fileName, sha256 } }));
    } catch {
      setProblems(["The file could not be built in this browser."]);
    } finally {
      setBusy(null);
    }
  }

  const done = (Object.keys(KINDS) as Kind[]).filter((kind) => downloads[kind]);

  return (
    <section
      aria-labelledby="exports-heading"
      className="flex flex-col gap-5 border-t border-line pt-8"
    >
      <div className="flex flex-col gap-1">
        <h2 id="exports-heading" className="display text-xl">
          Download the inventory
        </h2>
        <p className="max-w-2xl text-sm text-muted">
          Both files are built in your browser from the results on this page. The CBOM is checked
          against the CycloneDX 1.6 schema first, and the workbook is built from the same CBOM.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        {(Object.keys(KINDS) as Kind[]).map((kind) => (
          <Button
            key={kind}
            variant={kind === "json" ? "primary" : "quiet"}
            disabled={busy !== null}
            onClick={() => download(kind)}
          >
            {busy === kind ? "Building the file" : KINDS[kind].button}
          </Button>
        ))}
        <ButtonLink href="/report" variant="quiet">
          Open the printable report
        </ButtonLink>
      </div>

      <div aria-live="polite" className="flex flex-col gap-4">
        {problems && (
          <div className="flex flex-col gap-2 border-l-2 border-vulnerable pl-4 text-sm">
            <p>
              Nothing was downloaded. The CBOM did not pass the CycloneDX schema check, which
              points to a fault in this tool.
            </p>
            <ul className="flex flex-col gap-1 font-mono text-xs text-muted">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        )}

        {done.length > 0 && (
          <dl className="flex flex-col gap-3 text-sm">
            {done.map((kind) => (
              <div key={kind} className="flex flex-col gap-1">
                <dt>
                  {KINDS[kind].label} downloaded as{" "}
                  <span className="font-mono">{downloads[kind]!.fileName}</span>
                </dt>
                <dd className="text-muted">
                  SHA-256{" "}
                  <span className="break-all font-mono text-foreground">
                    {downloads[kind]!.sha256}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}
