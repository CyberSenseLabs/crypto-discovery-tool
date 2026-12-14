import { expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ExportPanel } from "@/components/results/export-panel";
import { fixtureScanState } from "../helpers/fixture-scan";

const downloadBytes = vi.fn();
vi.mock("@/lib/export/download", () => ({ downloadBytes }));
vi.mock("@/lib/cbom/validate", () => ({
  sha256Hex: async () => "0".repeat(64),
  validateCbom: () => ({ valid: false, errors: ["#/components/0/type: not allowed"] }),
}));

test("a CBOM that fails the schema check is not downloaded, in either format", async () => {
  render(<ExportPanel scan={await fixtureScanState()} />);

  fireEvent.click(screen.getByRole("button", { name: "Download CBOM (CycloneDX JSON)" }));
  expect(await screen.findByText(/Nothing was downloaded/)).toBeDefined();
  expect(screen.getByText("#/components/0/type: not allowed")).toBeDefined();

  fireEvent.click(screen.getByRole("button", { name: "Download Excel workbook" }));
  await vi.waitFor(() =>
    expect(screen.getByRole("button", { name: "Download Excel workbook" })).toHaveProperty("disabled", false),
  );
  expect(downloadBytes).not.toHaveBeenCalled();
  expect(screen.queryByText(/downloaded as/)).toBeNull();
});
