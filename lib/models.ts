import { z } from "zod";

/** Finding and Assessment records (BUILD_SPEC section 6.2). */

export const ASSET_TYPES = ["algorithm", "key", "certificate", "protocol"] as const;
export const PURPOSES = [
  "key_exchange",
  "signature",
  "encryption_in_transit",
  "encryption_at_rest",
  "hash",
] as const;
export const EXPOSURES = ["internet", "internal", "unknown"] as const;
export const MANAGED_BY = ["customer", "aws"] as const;

export const FindingSchema = z.object({
  /** Stable hash of the collector, account, region, resource and asset. */
  findingId: z.string(),
  collector: z.string(),
  observedAt: z.string(),
  accountId: z.string(),
  region: z.string(),
  service: z.string(),
  resourceArn: z.string(),
  resourceName: z.string(),
  assetType: z.enum(ASSET_TYPES),
  purpose: z.enum(PURPOSES),
  /** Algorithm family, for example RSA, ECDSA, AES, ML-KEM. Null when only a policy name is known. */
  algorithm: z.string().nullable(),
  /** Key size, curve, parameter set or security policy name. */
  parameter: z.string().nullable(),
  protocol: z.string().nullable(),
  protocolVersion: z.string().nullable(),
  exposure: z.enum(EXPOSURES),
  managedBy: z.enum(MANAGED_BY),
  /** The API operation the fact came from. */
  evidence: z.string(),
  details: z.record(z.string(), z.unknown()),
});
export type Finding = z.infer<typeof FindingSchema>;

export const QUANTUM_STATUS_VALUES = [
  "vulnerable",
  "hybrid_pq",
  "pq",
  "symmetric_ok",
  "symmetric_weak",
  "unknown",
] as const;

export const AssessmentSchema = z.object({
  quantumStatus: z.enum(QUANTUM_STATUS_VALUES),
  classicalStatus: z.enum(["ok", "weak", "deprecated"]),
  policyStatus: z.string(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  rationale: z.string(),
  recommendedAction: z.string(),
  ruleId: z.string(),
});
export type Assessment = z.infer<typeof AssessmentSchema>;
