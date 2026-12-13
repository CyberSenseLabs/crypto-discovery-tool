import { beforeEach, describe, expect, test, vi } from "vitest";

type Handler = (
  auth: () => Promise<{ userId: string | null; redirectToSignIn: (o?: unknown) => Response }>,
  request: { nextUrl: { pathname: string }; url: string },
) => Promise<Response | void>;

// Replace clerkMiddleware with a pass-through so the handler and options can be inspected.
vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: (handler: Handler, options: unknown) => ({ handler, options }),
  auth: vi.fn(),
}));

const redirect = new Response(null, { status: 307 });
const redirectToSignIn = vi.fn(() => redirect);

async function run(pathname: string, userId: string | null) {
  const mod = (await import("@/proxy")) as unknown as {
    default: { handler: Handler; options: Record<string, unknown> };
  };
  const auth = vi.fn(async () => ({ userId, redirectToSignIn }));
  const response = await mod.default.handler(auth, {
    nextUrl: { pathname },
    url: `https://example.test${pathname}`,
  });
  return { response, auth, options: mod.default.options };
}

beforeEach(() => redirectToSignIn.mockClear());

describe("proxy", () => {
  test.each(["/", "/sign-in", "/sign-up"])(
    "lets %s through without a session",
    async (path) => {
      const { response, auth } = await run(path, null);
      expect(response).toBeUndefined();
      expect(auth).not.toHaveBeenCalled();
    },
  );

  test.each(["/connect", "/scan", "/results", "/report", "/unknown"])(
    "redirects %s to sign-in without a session",
    async (path) => {
      const { response } = await run(path, null);
      expect(response).toBe(redirect);
      expect(redirectToSignIn).toHaveBeenCalledOnce();
    },
  );

  test.each(["/api/session", "/api/scan", "/api/aws/verify"])(
    "returns 401 for %s without a session",
    async (path) => {
      const { response } = await run(path, null);
      expect(response?.status).toBe(401);
      expect(redirectToSignIn).not.toHaveBeenCalled();
    },
  );

  test("lets a signed-in user through to app and API routes", async () => {
    expect((await run("/connect", "user_1")).response).toBeUndefined();
    expect((await run("/api/session", "user_1")).response).toBeUndefined();
  });

  test("uses our own sign-in pages and a strict nonce-based CSP", async () => {
    const { options } = await run("/", null);
    expect(options).toMatchObject({
      signInUrl: "/sign-in",
      signUpUrl: "/sign-up",
      contentSecurityPolicy: {
        strict: true,
        directives: {
          "frame-ancestors": ["'none'"],
          "object-src": ["'none'"],
        },
      },
    });
  });
});
