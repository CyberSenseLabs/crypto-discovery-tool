import { afterEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { VerifyRoleForm } from "@/components/verify-role-form";

const ROLE = "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly";

function respond(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("VerifyRoleForm", () => {
  test("shows the account for confirmation, then confirms it", async () => {
    const fetchMock = respond(200, { accountId: "123456789012", mode: "live" });
    render(<VerifyRoleForm savedRoleArn={ROLE} />);
    fireEvent.click(screen.getByRole("button", { name: "Check role" }));

    await waitFor(() => expect(screen.getByText("123456789012")).toBeDefined());
    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    // Only the role ARN leaves the browser.
    expect(JSON.parse(String(init.body))).toEqual({ roleArn: ROLE });

    fireEvent.click(screen.getByRole("button", { name: "Yes, this is my account" }));
    expect(screen.getByText(/Connected to 123456789012/)).toBeDefined();
  });

  test("says so when the result is a demonstration", async () => {
    respond(200, { accountId: "123456789012", mode: "mock" });
    render(<VerifyRoleForm savedRoleArn={ROLE} />);
    fireEvent.click(screen.getByRole("button", { name: "Check role" }));
    await waitFor(() => expect(screen.getByText(/Demonstration mode/)).toBeDefined());
  });

  test("rejects a wrong ARN without calling the server", () => {
    const fetchMock = respond(200, {});
    render(<VerifyRoleForm savedRoleArn={null} />);
    fireEvent.change(screen.getByLabelText("Role ARN"), {
      target: { value: "arn:aws:iam::123456789012:role/Admin" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check role" }));
    expect(screen.getByText(/Not connected/)).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("explains what to check when the role cannot be assumed", async () => {
    respond(403, { error: "assume_role_failed" });
    render(<VerifyRoleForm savedRoleArn={ROLE} />);
    fireEvent.click(screen.getByRole("button", { name: "Check role" }));
    await waitFor(() => expect(screen.getByText(/trust policy/)).toBeDefined());
  });
});
