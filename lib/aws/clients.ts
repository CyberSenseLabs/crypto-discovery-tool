import { createReadOnlyClient } from "@/lib/aws/client-factory";
import type { TemporaryCredentials } from "@/lib/aws/session";

type Middleware = (
  next: (args: { input: unknown }) => Promise<unknown>,
  context: { clientName?: string; commandName?: string },
) => (args: { input: unknown }) => Promise<unknown>;

interface Stack {
  middlewareStack: {
    add(m: Middleware, o: { step: "initialize"; priority: "low"; name: string }): void;
  };
}

/** Answers a command locally instead of calling AWS. Used in demonstration mode. */
export type FixtureResponder = (
  clientName: string,
  operation: string,
  input: unknown,
  region: string,
) => object;

export interface ClientProviderOptions {
  /** Null only in demonstration mode, where no request leaves the function. */
  credentials: TemporaryCredentials | null;
  /** When set, every command is answered by this function and AWS is never called. */
  fixtures?: FixtureResponder;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SDK client configs differ per service.
type ClientClass<C> = new (config: any) => C;

export interface ClientProvider {
  client<C>(ClientClass: ClientClass<C>, region: string): C;
  /** Number of commands sent so far, for the scan log. */
  apiCalls(): number;
}

const DEMO_CREDENTIALS = { accessKeyId: "demo", secretAccessKey: "demo" };

/**
 * Hands out guarded SDK clients for one scan request. Throttling is retried with
 * backoff by the SDK (BUILD_SPEC 7.6).
 */
export function createClientProvider(options: ClientProviderOptions): ClientProvider {
  let calls = 0;
  if (!options.credentials && !options.fixtures) {
    throw new Error("A client provider needs credentials or fixtures.");
  }

  return {
    apiCalls: () => calls,
    client(ClientClass, region) {
      const client = createReadOnlyClient(ClientClass, {
        region,
        credentials: options.credentials ?? DEMO_CREDENTIALS,
        maxAttempts: 5,
        retryMode: "standard",
      });
      // Runs after the read-only guard (priority "high" there, "low" here).
      (client as unknown as Stack).middlewareStack.add(
        (next, context) => async (args) => {
          calls += 1;
          if (!options.fixtures) return next(args);
          const operation = (context.commandName ?? "").replace(/Command$/, "");
          const output = options.fixtures(
            context.clientName ?? "",
            operation,
            args.input,
            region,
          );
          return { output: { $metadata: {}, ...output }, response: {} };
        },
        { step: "initialize", priority: "low", name: "countAndFixtures" },
      );
      return client;
    },
  };
}
