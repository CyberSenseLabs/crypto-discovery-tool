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

/**
 * Where a setting stands against the ASD ISM Guidelines for cryptography:
 *   meets_target         an algorithm and strength the ISM keeps approving past 2030
 *   approved_until_2030  approved today, but the ISM withdraws approval after 2030
 *   not_approved         not an approved algorithm, parameter set or protocol today
 *   not_assessed         the rules do not say
 */
export const POLICY_STATUS_VALUES = [
  "not_approved",
  "approved_until_2030",
  "meets_target",
  "not_assessed",
] as const;
export type PolicyStatus = (typeof POLICY_STATUS_VALUES)[number];

export const AssessmentSchema = z.object({
  quantumStatus: z.enum(QUANTUM_STATUS_VALUES),
  classicalStatus: z.enum(["ok", "weak", "deprecated"]),
  policyStatus: z.enum(POLICY_STATUS_VALUES),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  rationale: z.string(),
  recommendedAction: z.string(),
  ruleId: z.string(),
});
export type Assessment = z.infer<typeof AssessmentSchema>;
