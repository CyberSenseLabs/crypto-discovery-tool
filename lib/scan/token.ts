import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * A short-lived, signed permit for one scan. POST /api/scan/start issues it after
 * the daily cap check, and every per-region request must present it, so the cap
 * cannot be bypassed by calling the region endpoint directly. Nothing is stored.
 */
export interface ScanPermit {
  userId: string;
  accountId: string;
  expiresAt: number;
}

export const SCAN_PERMIT_MINUTES = 30;

function key(): Buffer {
  const secret = process.env.CLERK_SECRET_KEY;
  if (!secret) throw new Error("Scan permits need CLERK_SECRET_KEY.");
  // A derived key, so the Clerk secret itself is never used to sign permits.
  return createHmac("sha256", secret).update("lattice/scan-permit/v1").digest();
}

const sign = (payload: string) =>
  createHmac("sha256", key()).update(payload).digest("base64url");

export function issueScanPermit(userId: string, accountId: string, now = Date.now()): string {
  const permit: ScanPermit = {
    userId,
    accountId,
    expiresAt: now + SCAN_PERMIT_MINUTES * 60 * 1000,
  };
  const payload = Buffer.from(JSON.stringify(permit)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** Returns the permit only if it is intact, unexpired and belongs to this user. */
export function readScanPermit(token: unknown, userId: string, now = Date.now()): ScanPermit | null {
  if (typeof token !== "string") return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;

  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  try {
    const permit = JSON.parse(Buffer.from(payload, "base64url").toString()) as ScanPermit;
    if (permit.userId !== userId || permit.expiresAt <= now) return null;
    return permit;
  } catch {
    return null;
  }
}
