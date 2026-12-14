import { beforeEach, describe, expect, test, vi } from "vitest";

const auth = vi.fn();
vi.mock("@clerk/nextjs/server", () => ({
  auth: () => auth(),
  clerkClient: vi.fn(),
}));

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
type RouteModule = Partial<
  Record<(typeof METHODS)[number], (request: Request) => Promise<Response>>
>;

// Every route handler under app/api is picked up automatically, so a new route
// cannot be added without passing the "401 without a session" check.
const routes = import.meta.glob<RouteModule>("../../app/api/**/route.ts");

beforeEach(() => auth.mockReset());

describe("API routes", () => {
  test("at least one route is covered", () => {
    expect(Object.keys(routes).length).toBeGreaterThan(0);
  });

  for (const [file, load] of Object.entries(routes)) {
    const path = file.replace("../../app", "").replace("/route.ts", "");

    test(`${path} returns 401 without a session`, async () => {
      auth.mockResolvedValue({ userId: null });
      const mod = await load();
      const handlers = METHODS.filter((m) => typeof mod[m] === "function");
      expect(handlers.length).toBeGreaterThan(0);

      for (const method of handlers) {
        const request = new Request(`https://example.test${path}`, {
          method,
          body: method === "GET" ? undefined : "{}",
        });
        const response = await mod[method]!(request);
        expect(response.status, `${method} ${path}`).toBe(401);
      }
    });
  }

  test("/api/session returns the user ID with a session", async () => {
    auth.mockResolvedValue({ userId: "user_123" });
    const { GET } = await import("@/app/api/session/route");
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ userId: "user_123" });
  });
});
