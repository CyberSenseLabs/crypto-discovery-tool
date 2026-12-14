/**
 * Structured server logs (BUILD_SPEC sections 3 rule 5 and 11).
 *
 * The field list is closed on purpose: there is nowhere to put a resource name,
 * an ARN, an algorithm or a credential. Add fields here only if they are safe.
 */
export interface LogFields {
  event: "aws.verify" | "scan.start" | "scan.finish";
  userId: string;
  accountId?: string;
  outcome: "ok" | "error";
  /** The error's class name, never its message. */
  errorClass?: string;
  durationMs?: number;
  apiCalls?: number;
}

export function logEvent(fields: LogFields): void {
  console.log(JSON.stringify({ time: new Date().toISOString(), ...fields }));
}
