import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { Assessment, Finding } from "@/lib/models";
import { kmsAlgorithm } from "@/lib/aws/collectors/kms";
import { assess, parseRules } from "@/lib/rules/engine";
import { defaultRules } from "@/lib/rules/load";

const rules = defaultRules();

function finding(overrides: Partial<Finding>): Finding {
  return {
    findingId: "f",
    collector: "test",
    observedAt: "2026-12-14T00:00:00.000Z",
    accountId: "123456789012",
    region: "ap-southeast-2",
    service: "kms",
    resourceArn: "arn:aws:kms:ap-southeast-2:123456789012:key/example",
    resourceName: "example",
    assetType: "key",
    purpose: "signature",
    algorithm: null,
    parameter: null,
    protocol: null,
    protocolVersion: null,
    exposure: "internal",
    managedBy: "customer",
    evidence: "test",
    details: {},
    ...overrides,
  };
}

const endpoint = (service: string, overrides: Partial<Finding> = {}) =>
  finding({
    service,
    assetType: "protocol",
    purpose: "key_exchange",
    protocol: "TLS",
    exposure: "internet",
    ...overrides,
  });

type Expected = Partial<Assessment>;

// One fixture per rule. A rule with no fixture here fails the coverage test below.
const QUANTUM: Record<string, [Finding, Expected]> = {
  "pq-ml-kem-1024": [
    finding({ algorithm: "ML-KEM", parameter: "1024", purpose: "key_exchange" }),
    { quantumStatus: "pq", priority: 4, policyStatus: "meets_target" },
  ],
  "pq-ml-kem-768": [
    finding({ algorithm: "ML-KEM", parameter: "768", purpose: "key_exchange" }),
    { quantumStatus: "pq", priority: 4, policyStatus: "approved_until_2030" },
  ],
  "pq-ml-kem-512": [
    finding({ algorithm: "ML-KEM", parameter: "512", purpose: "key_exchange" }),
    { quantumStatus: "pq", priority: 2, policyStatus: "not_approved" },
  ],
  "pq-ml-kem": [
    finding({ algorithm: "ML-KEM", parameter: null, purpose: "key_exchange" }),
    { quantumStatus: "pq", priority: 3, policyStatus: "not_assessed" },
  ],
  "pq-ml-dsa-87": [
    finding({ algorithm: "ML-DSA", parameter: "87" }),
    { quantumStatus: "pq", priority: 4, policyStatus: "meets_target" },
  ],
  "pq-ml-dsa-65": [
    finding({ algorithm: "ML-DSA", parameter: "65" }),
    { quantumStatus: "pq", priority: 4, policyStatus: "approved_until_2030" },
  ],
  "pq-ml-dsa-44": [
    finding({ algorithm: "ML-DSA", parameter: "44" }),
    { quantumStatus: "pq", priority: 3, policyStatus: "not_approved" },
  ],
  "pq-ml-dsa": [
    finding({ algorithm: "ML-DSA", parameter: null }),
    { quantumStatus: "pq", priority: 3, policyStatus: "not_assessed" },
  ],
  "pq-elb-ml-kem-1024-policy": [
    endpoint("elbv2", {
      parameter: "ELBSecurityPolicy-TLS13-1-3-CNSA2-INTEROP1-FIPS-PQ-2026-07",
      details: { postQuantumKeyExchange: "pure", postQuantumGroups: ["MLKEM1024"] },
    }),
    { quantumStatus: "pq", priority: 4, policyStatus: "meets_target" },
  ],
  "hybrid-elb-policy": [
    endpoint("elbv2", { parameter: "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09", details: { postQuantumKeyExchange: "hybrid" } }),
    { quantumStatus: "hybrid_pq", priority: 4, policyStatus: "approved_until_2030" },
  ],
  "unlisted-elb-pq-policy": [
    endpoint("elbv2", { parameter: "ELBSecurityPolicy-TLS13-1-3-PQ-2099-01", details: { postQuantumKeyExchange: null } }),
    { quantumStatus: "hybrid_pq", priority: 3, policyStatus: "not_assessed" },
  ],
  "hybrid-apigateway-policy": [
    endpoint("apigateway", { parameter: "SecurityPolicy_TLS13_1_2_FIPS_PQ_2025_09" }),
    { quantumStatus: "hybrid_pq", priority: 4 },
  ],
  "hybrid-cloudfront": [
    endpoint("cloudfront", { parameter: "TLSv1.2_2021", protocolVersion: "TLSv1.2" }),
    { quantumStatus: "hybrid_pq", priority: 4 },
  ],
  "hybrid-vpn-ml-kem-512": [
    // Method 35 alongside 37 is still flagged: the peer may negotiate ML-KEM-512.
    endpoint("vpn", { algorithm: "DH", details: { additionalKeyExchanges: [35, 37] } }),
    { quantumStatus: "hybrid_pq", priority: 2, policyStatus: "not_approved" },
  ],
  "hybrid-vpn-required-round": [
    endpoint("vpn", {
      algorithm: "DH",
      details: { additionalKeyExchanges: [37], phase1MlKemRequired: true, phase2MlKemRequired: true },
    }),
    { quantumStatus: "hybrid_pq", priority: 4, policyStatus: "approved_until_2030" },
  ],
  "hybrid-vpn-additional-round": [
    // Required on phase 1 only: the tunnel can still fall back, so it needs work.
    endpoint("vpn", {
      algorithm: "DH",
      details: { additionalKeyExchanges: [36], phase1MlKemRequired: true, phase2MlKemRequired: false },
    }),
    { quantumStatus: "hybrid_pq", priority: 2, policyStatus: "approved_until_2030" },
  ],
  "hybrid-transfer-ssh": [
    endpoint("transfer", { details: { sshKexs: ["mlkem768x25519-sha256", "curve25519-sha256"] } }),
    { quantumStatus: "hybrid_pq", priority: 4 },
  ],
  "prestandard-transfer-kyber": [
    endpoint("transfer", { details: { sshKexs: ["x25519-kyber-512r3-sha256-d00@amazon.com"] } }),
    { quantumStatus: "unknown", priority: 2 },
  ],
  "classical-vpn-key-exchange": [
    endpoint("vpn", { algorithm: "DH", details: { additionalKeyExchanges: [] } }),
    { quantumStatus: "vulnerable", priority: 2 },
  ],
  "classical-transfer-key-exchange": [
    endpoint("transfer", { details: { sshKexs: ["curve25519-sha256"] } }),
    { quantumStatus: "vulnerable", priority: 1 },
  ],
  "classical-classic-load-balancer": [
    endpoint("elb-classic", { exposure: "internal" }),
    { quantumStatus: "vulnerable", priority: 2 },
  ],
  "classical-api-gateway": [
    endpoint("apigateway", { parameter: "SecurityPolicy_TLS13_1_3_2025_09", protocolVersion: "TLSv1.3" }),
    { quantumStatus: "vulnerable", priority: 1, classicalStatus: "ok", policyStatus: "approved_until_2030" },
  ],
  "classical-endpoint-key-exchange": [
    endpoint("elbv2", { parameter: "ELBSecurityPolicy-TLS13-1-2-2021-06" }),
    { quantumStatus: "vulnerable", priority: 1 },
  ],
  "unapproved-eddsa": [
    finding({ algorithm: "EdDSA", parameter: "Ed25519" }),
    { quantumStatus: "vulnerable", priority: 3, policyStatus: "not_approved" },
  ],
  "unapproved-secp256k1": [
    finding({ algorithm: "ECDSA", parameter: "secp256k1" }),
    { quantumStatus: "vulnerable", priority: 3, policyStatus: "not_approved" },
  ],
  "unapproved-sm2": [
    // An SM2 encryption key is caught here too, before the general rules.
    finding({ algorithm: "SM2", purpose: "encryption_at_rest", details: { keyUsage: "ENCRYPT_DECRYPT" } }),
    { quantumStatus: "vulnerable", priority: 3, policyStatus: "not_approved" },
  ],
  "classical-key-agreement": [
    finding({ algorithm: "ECDH", parameter: "P-256", purpose: "key_exchange" }),
    { quantumStatus: "vulnerable", priority: 2 },
  ],
  "classical-rsa-encryption": [
    finding({
      algorithm: "RSA",
      parameter: "4096",
      purpose: "encryption_at_rest",
      details: { keyUsage: "ENCRYPT_DECRYPT" },
    }),
    { quantumStatus: "vulnerable", priority: 2 },
  ],
  "classical-certificate-beyond-2030": [
    finding({ service: "acm-pca", algorithm: "RSA", parameter: "4096", assetType: "certificate", details: { notAfter: "2036-05-01T00:00:00.000Z" } }),
    { quantumStatus: "vulnerable", priority: 2, policyStatus: "approved_until_2030" },
  ],
  "classical-signature-aws-managed": [
    finding({ service: "acm", algorithm: "RSA", parameter: "2048", assetType: "certificate", managedBy: "aws", details: { notAfter: "2027-11-01T00:00:00.000Z" } }),
    { quantumStatus: "vulnerable", priority: 3 },
  ],
  "classical-signature": [
    finding({ algorithm: "ECDSA", parameter: "P-384", assetType: "certificate" }),
    { quantumStatus: "vulnerable", priority: 3 },
  ],
  "symmetric-aes-256": [
    finding({ algorithm: "AES", parameter: "256", purpose: "encryption_at_rest" }),
    { quantumStatus: "symmetric_ok", priority: 4 },
  ],
  "symmetric-aes-short": [
    finding({ algorithm: "AES", parameter: "128", purpose: "encryption_at_rest" }),
    { quantumStatus: "symmetric_weak", priority: 4 },
  ],
  "hash-long": [
    finding({ algorithm: "HMAC", parameter: "SHA-384", purpose: "hash" }),
    { quantumStatus: "symmetric_ok", priority: 4 },
  ],
  "hash-short": [
    finding({ algorithm: "HMAC", parameter: "SHA-256", purpose: "hash" }),
    { quantumStatus: "symmetric_weak", priority: 4 },
  ],
  "no-encryption-at-rest": [
    finding({ service: "rds", algorithm: "none", purpose: "encryption_at_rest" }),
    { quantumStatus: "unknown", classicalStatus: "weak", priority: 2 },
  ],
  unclassified: [
    finding({ algorithm: "Camellia", parameter: "256" }),
    { quantumStatus: "unknown", priority: 3, classicalStatus: "ok" },
  ],
};

const hybridListener = {
  parameter: "ELBSecurityPolicy-TLS13-1-2-PQ-2025-09",
  details: { postQuantumKeyExchange: "hybrid" },
};
const hybridDetails = hybridListener.details;
const CLASSICAL: Record<string, [Finding, Expected]> = {
  "api-gateway-below-1-2": [
    endpoint("apigateway", { parameter: "TLS_1_0", protocolVersion: "TLSv1.0" }),
    { classicalStatus: "deprecated", priority: 1, quantumStatus: "vulnerable", policyStatus: "not_approved" },
  ],
  "tls-below-1-2": [
    endpoint("elbv2", { ...hybridListener, details: { ...hybridDetails, protocols: ["TLSv1.1", "TLSv1.2"] } }),
    { classicalStatus: "deprecated", priority: 1, quantumStatus: "hybrid_pq" },
  ],
  "tls-minimum-below-1-2": [
    endpoint("cloudfront", { parameter: "TLSv1_2016", protocolVersion: "TLSv1" }),
    { classicalStatus: "deprecated", priority: 1, quantumStatus: "hybrid_pq" },
  ],
  "broken-cipher": [
    endpoint("elbv2", { details: { protocols: ["TLSv1.2"], ciphers: ["ECDHE-RSA-AES128-GCM-SHA256", "DES-CBC3-SHA"] } }),
    { classicalStatus: "deprecated", priority: 1 },
  ],
  "ssh-sha1": [
    endpoint("transfer", { exposure: "internal", details: { sshKexs: ["diffie-hellman-group14-sha1"] } }),
    { classicalStatus: "deprecated", priority: 1 },
  ],
  "ssh-sha1-mac": [
    endpoint("transfer", { exposure: "internal", details: { sshKexs: ["curve25519-sha256"], sshMacs: ["hmac-sha1"] } }),
    { classicalStatus: "deprecated", priority: 1 },
  ],
  "vpn-small-dh-group": [
    endpoint("vpn", { details: { phase1DhGroups: [2, 14, 20] } }),
    { classicalStatus: "deprecated", priority: 1 },
  ],
  "vpn-small-dh-group-phase2": [
    endpoint("vpn", { details: { phase1DhGroups: [20], phase2DhGroups: [5] } }),
    { classicalStatus: "deprecated", priority: 1 },
  ],
  "vpn-sha1-integrity": [
    endpoint("vpn", { details: { phase1DhGroups: [20], phase1Integrity: ["SHA1", "SHA2-256"] } }),
    { classicalStatus: "deprecated", priority: 1 },
  ],
  "vpn-sha1-integrity-phase2": [
    endpoint("vpn", { details: { phase1DhGroups: [20], phase1Integrity: ["SHA2-384"], phase2Integrity: ["SHA1", "SHA2-256"] } }),
    { classicalStatus: "deprecated", priority: 1, policyStatus: "not_approved" },
  ],
  "rsa-1024": [
    finding({ algorithm: "RSA", parameter: "1024", assetType: "certificate" }),
    { classicalStatus: "deprecated", priority: 1, quantumStatus: "vulnerable" },
  ],
  "sha1-signature": [
    finding({ algorithm: "RSA", parameter: "2048", assetType: "certificate", details: { signatureAlgorithm: "SHA1WITHRSA" } }),
    { classicalStatus: "deprecated", priority: 1 },
  ],
  "tls-no-forward-secrecy": [
    // AES256-GCM-SHA384 is AES-GCM but uses RSA key exchange.
    endpoint("elbv2", { ...hybridListener, details: { ...hybridDetails, protocols: ["TLSv1.2", "TLSv1.3"], ciphers: ["TLS_AES_256_GCM_SHA384", "ECDHE-RSA-AES256-GCM-SHA384", "AES256-GCM-SHA384"] } }),
    { classicalStatus: "weak", priority: 4, policyStatus: "not_approved" },
  ],
  "tls-cipher-not-aes-gcm": [
    // TLS 1.3 only with forward secrecy, but ChaCha20-Poly1305 is not AES-GCM.
    endpoint("elbv2", { ...hybridListener, details: { ...hybridDetails, protocols: ["TLSv1.3"], ciphers: ["TLS_AES_256_GCM_SHA384", "TLS_CHACHA20_POLY1305_SHA256"] } }),
    { classicalStatus: "weak", priority: 4, policyStatus: "not_approved" },
  ],
  "tls-1-2-load-balancer": [
    endpoint("elbv2", { ...hybridListener, details: { ...hybridDetails, protocols: ["TLSv1.2", "TLSv1.3"], ciphers: ["TLS_AES_256_GCM_SHA384"] } }),
    // Not broken today, so the priority stays where the quantum rule put it.
    { classicalStatus: "weak", priority: 4, quantumStatus: "hybrid_pq" },
  ],
  "tls-1-2-classic-load-balancer": [
    endpoint("elb-classic", { details: { protocols: ["TLSv1.2"] } }),
    { classicalStatus: "weak", priority: 1 },
  ],
  "tls-1-2-cloudfront": [
    endpoint("cloudfront", { parameter: "TLSv1.2_2021", protocolVersion: "TLSv1.2" }),
    { classicalStatus: "weak", priority: 4 },
  ],
  "tls-1-2-api-gateway": [
    endpoint("apigateway", { parameter: "SecurityPolicy_TLS13_1_2_PQ_2025_09", protocolVersion: "TLSv1.2" }),
    { classicalStatus: "weak", priority: 4 },
  ],
  "vpn-ikev1": [
    endpoint("vpn", { details: { phase1DhGroups: [20], ikeVersions: ["ikev1", "ikev2"] } }),
    // Weak, not broken: the priority stays where the quantum rule put it.
    { classicalStatus: "weak", priority: 2, policyStatus: "not_approved" },
  ],
  "classical-ok": [
    finding({ algorithm: "AES", parameter: "256", purpose: "encryption_at_rest" }),
    { classicalStatus: "ok", ruleId: "symmetric-aes-256" },
  ],
};

describe("default rules", () => {
  test("every rule has a fixture", () => {
    expect(Object.keys(QUANTUM).sort()).toEqual(rules.quantum.map((r) => r.id).sort());
    expect(Object.keys(CLASSICAL).sort()).toEqual(rules.classical.map((r) => r.id).sort());
  });

  test.each(Object.entries(QUANTUM))("quantum rule %s", (id, [input, expected]) => {
    const result = assess(input, rules);
    expect(result.ruleId.split("+")[0]).toBe(id);
    expect(result).toMatchObject(expected);
    expect(result.rationale.length).toBeGreaterThan(10);
    expect(result.recommendedAction.length).toBeGreaterThan(5);
  });

  test.each(Object.entries(CLASSICAL))("classical rule %s", (id, [input, expected]) => {
    const result = assess(input, rules);
    if (id !== "classical-ok") expect(result.ruleId.split("+")[1]).toBe(id);
    expect(result).toMatchObject(expected);
  });

  test("the spec's starter table holds", () => {
    for (const algorithm of ["RSA", "DH", "ECDH", "ECDSA", "EdDSA"]) {
      for (const parameter of ["2048", "P-521", "Ed25519"]) {
        expect(assess(finding({ algorithm, parameter }), rules).quantumStatus).toBe("vulnerable");
      }
    }
  });

  test("a classical problem raises priority and leads the explanation", () => {
    const result = assess(
      endpoint("cloudfront", { parameter: "TLSv1", protocolVersion: "TLSv1" }),
      rules,
    );
    expect(result).toMatchObject({ quantumStatus: "hybrid_pq", classicalStatus: "deprecated", priority: 1 });
    expect(result.rationale).toMatch(/^The endpoint still accepts TLS versions below 1\.2,/);
    expect(result.ruleId).toBe("hybrid-cloudfront+tls-minimum-below-1-2");
  });

  test("an endpoint that accepts only TLS 1.3 is not flagged for its TLS version", () => {
    const listener = endpoint("elbv2", {
      parameter: "ELBSecurityPolicy-TLS13-1-3-PQ-2025-09",
      protocolVersion: "TLSv1.3",
      details: { protocols: ["TLSv1.3"], ciphers: ["TLS_AES_256_GCM_SHA384"] },
    });
    expect(assess(listener, rules).classicalStatus).toBe("ok");
    const distribution = endpoint("cloudfront", { parameter: "TLSv1.3_2025", protocolVersion: "TLSv1.3" });
    expect(assess(distribution, rules).classicalStatus).toBe("ok");
  });

  test("no recommended action tells the reader to settle for TLS 1.2", () => {
    for (const rule of [...rules.quantum, ...rules.classical]) {
      expect(rule.assess.recommendedAction ?? "").not.toMatch(/TLS 1\.2|minimum of TLS/);
    }
  });

  test("API Gateway advice puts post-quantum key exchange before TLS 1.3 only", () => {
    const action = (parameter: string, protocolVersion: string) =>
      assess(endpoint("apigateway", { parameter, protocolVersion }), rules).recommendedAction;

    for (const [policy, version] of [["TLS_1_0", "TLSv1.0"], ["TLS_1_2", "TLSv1.2"], ["SecurityPolicy_TLS13_1_3_2025_09", "TLSv1.3"]]) {
      expect(action(policy, version)).toMatch(/Move to a security policy with PQ in its name/);
    }
    // A domain already on a post-quantum policy is told to keep it.
    const hybrid = action("SecurityPolicy_TLS13_1_2_PQ_2025_09", "TLSv1.2");
    expect(hybrid).toMatch(/Keep this policy for now/);
    expect(hybrid).toMatch(/record the older TLS version as a gap/);
    // The Regional TLS 1.3-only policies have no post-quantum key exchange.
    for (const rule of [...rules.quantum, ...rules.classical]) {
      expect(rule.assess.recommendedAction ?? "").not.toMatch(/SecurityPolicy_TLS13_1_3_/);
    }
  });

  test("the worse ISM status of the two matching rules stands", () => {
    // Hybrid until 2030, but TLS 1.2 is not approved today.
    const listener = endpoint("elbv2", { ...hybridListener, details: { ...hybridDetails, protocols: ["TLSv1.2", "TLSv1.3"] } });
    expect(assess(listener, rules).policyStatus).toBe("not_approved");
    // AES-256 meets the target and nothing classical is wrong with it.
    const key = finding({ algorithm: "AES", parameter: "256", purpose: "encryption_at_rest" });
    expect(assess(key, rules).policyStatus).toBe("meets_target");
    // A classical algorithm on its own is approved until 2030.
    expect(assess(finding({ algorithm: "RSA", parameter: "4096" }), rules).policyStatus).toBe("approved_until_2030");
    expect(assess(finding({ algorithm: "RSA", parameter: "1024" }), rules).policyStatus).toBe("not_approved");
  });

  test("no hybrid rule says nothing needs to change: hybrid is an interim state", () => {
    const hybrid = rules.quantum.filter((r) => r.assess.quantumStatus === "hybrid_pq" && r.assess.policyStatus === "approved_until_2030");
    expect(hybrid.length).toBeGreaterThanOrEqual(5);
    for (const rule of hybrid) {
      expect(rule.assess.recommendedAction).not.toMatch(/No change needed/);
      expect(rule.assess.recommendedAction).toMatch(/interim state/);
    }
  });

  test("keys the ISM does not approve say so, not only that they are quantum-vulnerable", () => {
    for (const keySpec of ["ECC_NIST_EDWARDS25519", "ECC_SECG_P256K1", "SM2"]) {
      const result = assess(finding(kmsAlgorithm(keySpec, "SIGN_VERIFY")), rules);
      expect(result.policyStatus).toBe("not_approved");
      expect(result.rationale).toMatch(/not an\s+ASD-approved algorithm/);
    }
    // ECDSA on a NIST curve stays approved until 2030.
    const p384 = assess(finding(kmsAlgorithm("ECC_NIST_P384", "SIGN_VERIFY")), rules);
    expect(p384).toMatchObject({ ruleId: "classical-signature", policyStatus: "approved_until_2030" });
  });

  test("TLS suites that are AES-GCM with forward secrecy are not flagged", () => {
    const suites = (ciphers: string[]) =>
      assess(endpoint("elbv2", { ...hybridListener, details: { ...hybridDetails, protocols: ["TLSv1.3"], ciphers } }), rules);
    expect(suites(["TLS_AES_128_GCM_SHA256", "TLS_AES_256_GCM_SHA384"]).classicalStatus).toBe("ok");
    // A CBC suite with ECDHE has forward secrecy but is not AES-GCM (ISM-1369).
    expect(suites(["ECDHE-RSA-AES128-SHA256"]).ruleId).toBe("hybrid-elb-policy+tls-cipher-not-aes-gcm");
    // RSA key exchange has no forward secrecy (ISM-1453).
    expect(suites(["AES128-GCM-SHA256"]).ruleId).toBe("hybrid-elb-policy+tls-no-forward-secrecy");
    expect(suites(["DHE-RSA-AES256-GCM-SHA384"]).classicalStatus).toBe("ok");
  });

  test("IKEv1 is reported against ISM-1233", () => {
    const tunnel = assess(endpoint("vpn", { details: { ikeVersions: ["ikev1", "ikev2"] } }), rules);
    expect(tunnel.rationale).toMatch(/ISM-1233/);
    expect(assess(endpoint("vpn", { details: { ikeVersions: ["ikev2"] } }), rules).classicalStatus).toBe("ok");
  });

  test("certificates are ranked by whether they outlive 2030", () => {
    const certificate = (notAfter: string | null, managedBy: Finding["managedBy"] = "customer") =>
      assess(finding({ algorithm: "ECDSA", parameter: "P-384", assetType: "certificate", managedBy, details: { notAfter } }), rules);
    expect(certificate("2030-12-31T23:59:59.000Z")).toMatchObject({ ruleId: "classical-signature", priority: 3 });
    expect(certificate("2031-01-01T00:00:00.000Z")).toMatchObject({ ruleId: "classical-certificate-beyond-2030", priority: 2 });
    expect(certificate("2045-06-30T00:00:00.000Z").priority).toBe(2);
    expect(certificate(null).priority).toBe(3);
    // A key is not a certificate: the expiry rule does not apply.
    expect(assess(finding({ algorithm: "RSA", parameter: "4096", details: { notAfter: "2040-01-01T00:00:00.000Z" } }), rules).ruleId).toBe("classical-signature");
  });

  test("signature advice names ML-DSA-87 and 2030, and says what to do when AWS holds the certificate", () => {
    const byId = Object.fromEntries(rules.quantum.map((r) => [r.id, r.assess]));
    for (const id of ["classical-signature", "classical-certificate-beyond-2030", "classical-signature-aws-managed"]) {
      expect(byId[id].recommendedAction).toMatch(/ML-DSA-87/);
      expect(`${byId[id].rationale} ${byId[id].recommendedAction}`).toMatch(/2030/);
    }
    expect(byId["classical-signature-aws-managed"].recommendedAction).toMatch(/cannot move an AWS-managed certificate/);
  });

  test("symmetric and hash rationales cite the ISM's 2030 date", () => {
    const byId = Object.fromEntries(rules.quantum.map((r) => [r.id, r.assess]));
    for (const id of ["symmetric-aes-256", "symmetric-aes-short", "hash-long", "hash-short"]) {
      expect(byId[id].rationale).toMatch(/2030/);
    }
  });

  test("the recommended additional VPN method is 37, never 35", () => {
    for (const rule of rules.quantum.filter((r) => r.match.service?.includes("vpn"))) {
      expect(rule.assess.recommendedAction).toMatch(/method\s+37/);
      expect(rule.assess.recommendedAction).not.toMatch(/36 or 37|use method 3[56]/);
    }
  });

  test("internet-facing classical key exchange outranks internal", () => {
    const policy = { parameter: "ELBSecurityPolicy-TLS13-1-2-2021-06" };
    expect(assess(endpoint("elbv2", { ...policy, exposure: "internet" }), rules).priority).toBe(1);
    expect(assess(endpoint("elbv2", { ...policy, exposure: "internal" }), rules).priority).toBe(2);
    expect(assess(endpoint("elbv2", { ...policy, exposure: "unknown" }), rules).priority).toBe(2);
  });

  test("the header says the ISM check has not been done", () => {
    expect(rules.meta).toEqual({
      version: "0.1.0",
      ismVersion: null,
      ismCheckedOn: null,
      awsNamesCheckedOn: "2026-12-15",
    });
  });
});

describe("rules documentation", () => {
  test("the solution architecture lists every rule, in file order", () => {
    const doc = readFileSync("docs/solution-architecture.md", "utf8");
    const section = doc.slice(doc.indexOf("### 7.4"), doc.indexOf("### 7.5"));
    const listed = [...section.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((m) => m[1]);
    expect(listed).toEqual([...rules.quantum, ...rules.classical].map((r) => r.id));
  });
});

describe("rules file validation", () => {
  const text = readFileSync("lib/rules/default.yaml", "utf8");

  test("rejects a file without a catch-all", () => {
    expect(() => parseRules(text.replace(/ {2}- id: unclassified\n {4}match: \{\}/, "  - id: unclassified\n    match: { algorithm: [X] }"))).toThrow(/catch-all/);
  });

  test("rejects unknown fields, statuses and priorities", () => {
    expect(() => parseRules(text.replace("quantumStatus: pq", "quantumStatus: safe"))).toThrow();
    expect(() => parseRules(text.replace("priority: 4", "priority: 5"))).toThrow();
    expect(() => parseRules(text.replace("policyStatus: meets_target", "policyStatus: compliant"))).toThrow();
    expect(() => parseRules(text.replace("match: { algorithm: [ML-KEM] }", "match: { algorithim: [ML-KEM] }"))).toThrow();
  });

  test("rejects duplicate rule IDs", () => {
    expect(() => parseRules(text.replace("id: pq-ml-dsa\n", "id: pq-ml-kem\n"))).toThrow(/unique/);
  });
});
