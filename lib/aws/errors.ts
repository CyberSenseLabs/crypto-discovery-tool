import type { GapReason } from "@/lib/scan/events";

/** Maps an AWS SDK error to a coverage-gap reason using its name only. */
export function gapReason(error: unknown): GapReason {
  const name = error instanceof Error ? error.name : "";
  const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
    ?.httpStatusCode;
  if (/AccessDenied|Unauthorized|AuthFailure|Forbidden|NotAuthorized/i.test(name) || status === 403) {
    return "access_denied";
  }
  if (/Throttl|TooManyRequests|RequestLimitExceeded|SlowDown/i.test(name) || status === 429) {
    return "throttled";
  }
  if (/OptInRequired|UnrecognizedClient|InvalidClientTokenId|UnknownEndpoint|ENOTFOUND|SubscriptionRequired/i.test(name)) {
    return "not_available";
  }
  return "error";
}

export function errorClass(error: unknown): string {
  return error instanceof Error ? error.name : "UnknownError";
}
