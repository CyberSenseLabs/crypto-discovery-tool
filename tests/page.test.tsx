import { expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import Page from "@/app/page";
import { ReadOnlyPromise } from "@/components/read-only-promise";

test("landing page shows the product name and a sign-in link", () => {
  render(<Page />);
  expect(screen.getByRole("heading", { level: 1, name: "Lattice" })).toBeDefined();
  expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(
    "/sign-in",
  );
});

test("sign-in panel states the read-only promise in three lines", () => {
  render(<ReadOnlyPromise />);
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
});
