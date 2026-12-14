import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Page from "@/app/page";
import { ReadOnlyPromise } from "@/components/read-only-promise";
import { AlgorithmChip } from "@/components/ui/algorithm-chip";
import { readOnlyAccess, readOnlyActionCount } from "@/lib/aws-access";
import { QUANTUM_STATUSES, STATUS_DISPLAY } from "@/lib/quantum-status";
import policy from "@/policies/aws-readonly-policy.json";

// The hero canvas needs a real browser; it is decorative, so stub it here.
vi.mock("@/components/lattice", () => ({ Lattice: () => null }));

describe("landing page", () => {
  test("says what the tool does and links to sign-in", () => {
    render(<Page />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      "quantum computer",
    );
    const links = screen.getAllByRole("link", { name: /sign in/i });
    expect(links.every((l) => l.getAttribute("href") === "/sign-in")).toBe(true);
  });

  test("lists every action in the read-only policy file", () => {
    render(<Page />);
    const text = document.body.textContent ?? "";
    for (const action of policy.Statement[0].Action) {
      expect(text).toContain(action.split(":")[1]);
    }
    expect(text).toContain(`these ${policy.Statement[0].Action.length} actions`);
  });
});

describe("read-only access list", () => {
  test("groups every policy action under a service", () => {
    const total = readOnlyAccess().reduce((n, g) => n + g.actions.length, 0);
    expect(total).toBe(readOnlyActionCount());
  });

  test("contains only read operations", () => {
    for (const group of readOnlyAccess()) {
      for (const action of group.actions) {
        // apigateway:GET is the IAM spelling of API Gateway's read verb.
        expect(action).toMatch(/^(List|Describe|Get|Lookup|GET)/);
      }
    }
  });
});

describe("design system", () => {
  test("sign-in panel states the read-only promise in three lines", () => {
    render(<ReadOnlyPromise />);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  test("every quantum status has a label and a distinct glyph", () => {
    const glyphs = QUANTUM_STATUSES.map((s) => STATUS_DISPLAY[s].glyph);
    expect(new Set(glyphs).size).toBe(QUANTUM_STATUSES.length);
    for (const status of QUANTUM_STATUSES) {
      expect(STATUS_DISPLAY[status].label.length).toBeGreaterThan(0);
    }
  });

  test("a chip names its status in text, not only by colour", () => {
    render(<AlgorithmChip name="RSA-2048" status="vulnerable" />);
    expect(screen.getByText("RSA-2048")).toBeDefined();
    expect(screen.getByText("(Quantum-vulnerable)")).toBeDefined();
  });
});
