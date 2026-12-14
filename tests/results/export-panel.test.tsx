import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { unzipSync } from "fflate";
import { ExportPanel } from "@/components/results/export-panel";
import { sha256Hex, validateCbom } from "@/lib/cbom/validate";
import type { ScanState } from "@/lib/scan/state";
import { TOOL_VERSION } from "@/lib/version";
import { fixtureScanState } from "../helpers/fixture-scan";

const saved: { bytes: Uint8Array<ArrayBuffer>; fileName: string; type: string }[] = [];
vi.mock("@/lib/export/download", () => ({
  downloadBytes: (bytes: Uint8Array<ArrayBuffer>, fileName: string, type: string) =>
    saved.push({ bytes, fileName, type }),
}));

let scan: ScanState;
beforeAll(async () => {
  scan = await fixtureScanState();
});
beforeEach(() => {
  saved.length = 0;
});

const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");

describe("export panel", () => {
  test("downloads a schema-valid CBOM and shows its SHA-256", async () => {
    render(<ExportPanel scan={scan} />);
    fireEvent.click(screen.getByRole("button", { name: "Download CBOM (CycloneDX JSON)" }));

    const fileName = `123456789012_cbom_${day}_v${TOOL_VERSION}.cdx.json`;
    expect(await screen.findByText(fileName)).toBeDefined();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ fileName, type: "application/vnd.cyclonedx+json" });

    const bom = JSON.parse(new TextDecoder().decode(saved[0].bytes));
    expect(validateCbom(bom).valid).toBe(true);
    expect(bom.components.length).toBeGreaterThan(25);

    // The hash on screen is the hash of the exact bytes that were saved.
    expect(screen.getByText(await sha256Hex(saved[0].bytes))).toBeDefined();
  });

  test("downloads a workbook built from the same CBOM", async () => {
    render(<ExportPanel scan={scan} />);
    fireEvent.click(screen.getByRole("button", { name: "Download CBOM (CycloneDX JSON)" }));
    await screen.findByText(/\.cdx\.json$/);
    fireEvent.click(screen.getByRole("button", { name: "Download Excel workbook" }));
    expect(await screen.findByText(`123456789012_cbom_${day}_v${TOOL_VERSION}.xlsx`)).toBeDefined();

    expect(saved).toHaveLength(2);
    const bom = JSON.parse(new TextDecoder().decode(saved[0].bytes));
    const cover = new TextDecoder().decode(unzipSync(saved[1].bytes)["xl/worksheets/sheet1.xml"]);
    expect(cover).toContain(bom.serialNumber);
    expect(screen.getByText(await sha256Hex(saved[1].bytes))).toBeDefined();
  });

  test("builds a new CBOM when the scan changes", async () => {
    const { rerender } = render(<ExportPanel scan={scan} />);
    fireEvent.click(screen.getByRole("button", { name: "Download CBOM (CycloneDX JSON)" }));
    await screen.findByText(/\.cdx\.json$/);
    rerender(<ExportPanel scan={{ ...scan }} />);
    fireEvent.click(screen.getByRole("button", { name: "Download CBOM (CycloneDX JSON)" }));
    await vi.waitFor(() => expect(saved).toHaveLength(2));
    const serial = (i: number) => JSON.parse(new TextDecoder().decode(saved[i].bytes)).serialNumber;
    expect(serial(0)).not.toBe(serial(1));
  });
});
