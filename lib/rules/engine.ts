import { parse } from "yaml";
import { z } from "zod";
import {
  POLICY_STATUS_VALUES,
  QUANTUM_STATUS_VALUES,
  type Assessment,
  type Finding,
  type PolicyStatus,
} from "@/lib/models";

/** The rules engine (BUILD_SPEC section 8). Pure: no file or network access. */

const strings = z.array(z.string()).nonempty().optional();
const Match = z
  .object({
    service: strings,
    assetType: strings,
    purpose: strings,
    algorithm: strings,
    parameter: strings,
    protocolVersion: strings,
    exposure: strings,
    managedBy: strings,
    parameterMatches: z.string().optional(),
    details: z.record(z.string(), z.string()).optional(),
  })
  .strict();

const Priority = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const ClassicalStatus = z.enum(["ok", "weak", "deprecated"]);
const PolicyStatusValue = z.enum(POLICY_STATUS_VALUES);

const QuantumRule = z
  .object({
    id: z.string(),
    match: Match,
    assess: z
      .object({
        quantumStatus: z.enum(QUANTUM_STATUS_VALUES),
        classicalStatus: ClassicalStatus.optional(),
        priority: z.union([
          Priority,
          z.object({ internet: Priority, internal: Priority, unknown: Priority }).strict(),
        ]),
        policyStatus: PolicyStatusValue.optional(),
        rationale: z.string(),
        recommendedAction: z.string(),
      })
      .strict(),
  })
  .strict();

const ClassicalRule = z
  .object({
    id: z.string(),
    match: Match,
    assess: z
      .object({
        classicalStatus: ClassicalStatus,
        policyStatus: PolicyStatusValue.optional(),
        priority: Priority.optional(),
        rationale: z.string().optional(),
        recommendedAction: z.string().optional(),
      })
      .strict(),
  })
  .strict();

const RulesFile = z
  .object({
    meta: z
      .object({
        version: z.string(),
        ismVersion: z.string().nullable(),
        ismCheckedOn: z.string().nullable(),
        awsNamesCheckedOn: z.string().nullable(),
      })
      .strict(),
    quantum: z.array(QuantumRule).nonempty(),
    classical: z.array(ClassicalRule).nonempty(),
  })
  .strict();

export type RulesMeta = z.infer<typeof RulesFile>["meta"];
type MatchSpec = z.infer<typeof Match>;
type Matcher = (finding: Finding) => boolean;

export interface Rules {
  meta: RulesMeta;
  quantum: (z.infer<typeof QuantumRule> & { matches: Matcher })[];
  classical: (z.infer<typeof ClassicalRule> & { matches: Matcher })[];
}

const LIST_FIELDS = [
  "service",
  "assetType",
  "purpose",
  "algorithm",
  "parameter",
  "protocolVersion",
  "exposure",
  "managedBy",
] as const;

function compile(spec: MatchSpec): Matcher {
  const parameter = spec.parameterMatches ? new RegExp(spec.parameterMatches, "i") : null;
  const details = Object.entries(spec.details ?? {}).map(
    ([field, pattern]) => [field, new RegExp(pattern, "i")] as const,
  );

  return (finding) => {
    for (const field of LIST_FIELDS) {
      const allowed = spec[field];
      if (allowed && !allowed.includes(String(finding[field]))) return false;
    }
    if (parameter && !parameter.test(finding.parameter ?? "")) return false;
    for (const [field, pattern] of details) {
      const value = finding.details[field];
      const values = Array.isArray(value) ? value : value == null ? [] : [value];
      if (!values.some((v) => pattern.test(String(v)))) return false;
    }
    return true;
  };
}

const isCatchAll = (spec: MatchSpec) => Object.keys(spec).length === 0;

/** Parses and checks a rules file. Throws if it is malformed or has no catch-all. */
export function parseRules(yamlText: string): Rules {
  const file = RulesFile.parse(parse(yamlText));

  for (const list of [file.quantum, file.classical]) {
    if (!isCatchAll(list[list.length - 1].match)) {
      throw new Error("The last rule in each list must be a catch-all with an empty match.");
    }
    const ids = list.map((rule) => rule.id);
    if (new Set(ids).size !== ids.length) throw new Error("Rule IDs must be unique.");
  }

  return {
    meta: file.meta,
    quantum: file.quantum.map((rule) => ({ ...rule, matches: compile(rule.match) })),
    classical: file.classical.map((rule) => ({ ...rule, matches: compile(rule.match) })),
  };
}

type PriorityValue = Assessment["priority"];

/** Tags one finding. The first matching rule wins in each list. */
export function assess(finding: Finding, rules: Rules): Assessment {
  const quantum = rules.quantum.find((rule) => rule.matches(finding))!;
  const classical = rules.classical.find((rule) => rule.matches(finding))!;

  const base: PriorityValue =
    typeof quantum.assess.priority === "number"
      ? quantum.assess.priority
      : quantum.assess.priority[finding.exposure];
  // A classical problem can raise the priority (a lower number) but never lower it.
  const priority = Math.min(base, classical.assess.priority ?? 4) as PriorityValue;

  const order = { ok: 0, weak: 1, deprecated: 2 } as const;
  const fromQuantum = quantum.assess.classicalStatus ?? "ok";
  const classicalStatus =
    order[classical.assess.classicalStatus] >= order[fromQuantum]
      ? classical.assess.classicalStatus
      : fromQuantum;

  // The worse of the two policy statuses stands: a post-quantum endpoint that also
  // accepts an unapproved protocol is not approved as configured.
  const severity: Record<PolicyStatus, number> = {
    meets_target: 0,
    not_assessed: 1,
    approved_until_2030: 2,
    not_approved: 3,
  };
  const fromQuantumPolicy = quantum.assess.policyStatus ?? "not_assessed";
  const fromClassicalPolicy = classical.assess.policyStatus;
  const policyStatus =
    fromClassicalPolicy && severity[fromClassicalPolicy] > severity[fromQuantumPolicy]
      ? fromClassicalPolicy
      : fromQuantumPolicy;

  const flagged = classical.assess.classicalStatus !== "ok";
  const join = (first: string, second: string | undefined) =>
    flagged && second ? `${second} ${first}` : first;

  return {
    quantumStatus: quantum.assess.quantumStatus,
    classicalStatus,
    policyStatus,
    priority,
    rationale: join(quantum.assess.rationale, classical.assess.rationale),
    recommendedAction: join(quantum.assess.recommendedAction, classical.assess.recommendedAction),
    ruleId: flagged ? `${quantum.id}+${classical.id}` : quantum.id,
  };
}
