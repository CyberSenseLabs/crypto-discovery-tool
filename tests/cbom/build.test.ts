import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import {
  NS,
  algorithmPrimitive,
  buildCbom,
  classicalSecurityBits,
  exportFileName,
  nistQuantumLevel,
  type Cbom,
} from "@/lib/cbom/build";
import { sha256Hex, validateCbom } from "@/lib/cbom/validate";
import { initialScanState, type ScanState } from "@/lib/scan/state";
import { TOOL_VERSION } from "@/lib/version";
import { fixtureScanState } from "../helpers/fixture-scan";

const OPTIONS = {
  uuid: "3e671687-395b-41f5-a30f-a58921a69b79",
  timestamp: new Date("2026-12-14T02:03:04.567Z"),
};

let scan: ScanState;
let bom: Cbom;
beforeAll(async () => {
  scan = await fixtureScanState();
  bom = buildCbom(scan, OPTIONS);
});

const value = (properties: { name: string; value: string }[], name: string) =>
  properties.find((p) => p.name === `${NS}:${name}`)?.value;
const ofType = (type: string) => bom.components.filter((c) => c.cryptoProperties.assetType === type);

describe("CBOM from the example scan", () => {
  test("passes the bundled CycloneDX 1.6 schema", () => {
    expect(validateCbom(bom)).toEqual({ valid: true, errors: [] });
    expect(bom).toMatchObject({
      bomFormat: "CycloneDX",
      specVersion: "1.6",
      serialNumber: `urn:uuid:${OPTIONS.uuid}`,
      version: 1,
    });
    expect(bom.metadata.timestamp).toBe("2026-12-14T02:03:04Z");
    expect(bom.metadata.tools.components[0]).toMatchObject({ version: TOOL_VERSION });
    expect(bom.metadata.component.name).toBe("AWS account 123456789012");
  });

  test("every component is a cryptographic asset with its own reference", () => {
    const refs = bom.components.map((c) => c["bom-ref"]);
    expect(new Set(refs).size).toBe(refs.length);
    for (const component of bom.components) {
      expect(component.type).toBe("cryptographic-asset");
      expect(component.name.length).toBeGreaterThan(0);
    }
  });

  test("each distinct algorithm appears once, however many resources use it", () => {
    const names = ofType("algorithm").map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(["AES-256", "RSA-2048", "ML-DSA-65", "ECDH-P-256"]));

    const aes = ofType("algorithm").find((c) => c.name === "AES-256")!;
    const used = scan.findings.filter(
      (f) => f.finding.algorithm === "AES" && f.finding.parameter === "256",
    ).length;
    expect(used).toBeGreaterThan(1);
    expect(value(aes.properties, "uses")).toBe(String(used));
    expect(aes.cryptoProperties.algorithmProperties).toMatchObject({
      primitive: "block-cipher",
      parameterSetIdentifier: "256",
      nistQuantumSecurityLevel: 5,
    });
  });

  test("every finding is in the CBOM exactly once, with its assessment", () => {
    const seen: string[] = [];
    for (const component of bom.components) {
      const id = value(component.properties, "findingId");
      if (id) {
        seen.push(id);
        expect(value(component.properties, "ruleId")).toBeTruthy();
        expect(value(component.properties, "quantumStatus")).toBeTruthy();
        expect(value(component.properties, "priority")).toMatch(/^[1-4]$/);
      }
      for (const occurrence of component.evidence?.occurrences ?? []) {
        const context = JSON.parse(occurrence.additionalContext!);
        seen.push(context.findingId);
        expect(context.ruleId).toBeTruthy();
        expect(occurrence.location).toMatch(/^arn:aws:/);
      }
    }
    expect(seen.sort()).toEqual(scan.findings.map((f) => f.finding.findingId).sort());
  });

  test("assets map to the right CycloneDX asset types", () => {
    const count = (assetType: string) =>
      scan.findings.filter((f) => f.finding.assetType === assetType).length;
    expect(ofType("related-crypto-material")).toHaveLength(count("key"));
    expect(ofType("certificate")).toHaveLength(count("certificate"));
    expect(ofType("protocol")).toHaveLength(count("protocol"));
  });

  test("keys point at an algorithm in the same CBOM and carry no key material", () => {
    const refs = new Set(bom.components.map((c) => c["bom-ref"]));
    for (const key of ofType("related-crypto-material")) {
      const material = key.cryptoProperties.relatedCryptoMaterialProperties!;
      expect(refs.has(String(material.algorithmRef))).toBe(true);
      expect(material).not.toHaveProperty("value");
      expect(String(material.id)).toMatch(/^arn:aws:kms:/);
    }
    const pq = ofType("related-crypto-material").find((c) => c.name === "alias/release-signing-pq")!;
    expect(value(pq.properties, "quantumStatus")).toBe("pq");
  });

  test("protocol endpoints carry type, version and policy", () => {
    const types = ofType("protocol").map((c) => c.cryptoProperties.protocolProperties!.type);
    expect(new Set(types)).toEqual(new Set(["tls", "ssh", "ike"]));
    const classic = ofType("protocol").find((c) => c.name === "legacy-classic:443")!;
    expect(value(classic.properties, "securityPolicy")).toBe("ELBSecurityPolicy-2016-08");
    expect(value(classic.properties, "priority")).toBe("1");
  });

  test("never contains secret material from AWS responses", () => {
    const text = JSON.stringify(bom);
    expect(text).not.toContain("fixture-psk-must-never-appear");
    expect(text).not.toMatch(/PreSharedKey|SecretAccessKey|SessionToken/);
  });

  test("records readiness, the rules version and what was not read", () => {
    const meta = bom.metadata.properties;
    expect(value(meta, "readiness:percent")).toBe("22");
    expect(value(meta, "readiness:endpointsReady")).toBe("2");
    expect(value(meta, "readiness:definition")).toMatch(/nothing older than TLS 1\.3.*required on both phases.*ML-KEM-512/);
    expect(value(meta, "readiness:endpointsTotal")).toBe("9");
    expect(value(meta, "readiness:noReadyOption")).toBe("3");
    expect(value(meta, "readiness:noReadyOptionOfferingPostQuantum")).toBe("1");
    expect(value(meta, "readiness:noReadyOptionServices")).toBe("apigateway");
    expect(value(meta, "signatureReadiness:ready")).toBe("1");
    expect(Number(value(meta, "signatureReadiness:total"))).toBeGreaterThan(3);
    expect(value(meta, "signatureReadiness:definition")).toMatch(/ML-DSA-65 or ML-DSA-87.*AWS-managed/);
    expect(value(meta, "rulesVersion")).toBe("0.1.0");
    expect(value(meta, "ismVersion")).toBe("not verified");
    expect(value(meta, "dataSource")).toBe("demonstration data");
    expect(value(meta, "regions")).toBe("ap-southeast-2, us-east-1");
    expect(bom.properties).toContainEqual({
      name: `${NS}:coverage:gap`,
      value: "us-east-1|transfer|access_denied",
    });
    expect(value(bom.properties, "coverage:resourcesNotRead")).toBe("1");
  });

  test("is the same for the same scan and options", () => {
    expect(JSON.stringify(buildCbom(scan, OPTIONS))).toBe(JSON.stringify(bom));
  });

  test("an empty scan still gives a valid CBOM", () => {
    const empty = buildCbom({ ...initialScanState, phase: "done", accountId: "123456789012" }, OPTIONS);
    expect(empty.components).toEqual([]);
    expect(validateCbom(empty).valid).toBe(true);
    expect(value(empty.metadata.properties, "readiness:percent")).toBe("n/a");
  });
});

describe("schema check", () => {
  test("rejects a CBOM that breaks the schema and says where", () => {
    const broken = structuredClone(bom) as unknown as { components: Record<string, unknown>[] };
    broken.components[0].type = "cryptographic-thing";
    delete broken.components[1].name;
    const result = validateCbom(broken);
    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toMatch(/#\/components\/0\/type/);
    expect(result.errors.join("\n")).toMatch(/required property "name"/);
    expect(result.errors.length).toBeLessThanOrEqual(20);
  });

  test("rejects unknown crypto property values and a bad serial number", () => {
    const badPrimitive = structuredClone(bom);
    badPrimitive.components[0].cryptoProperties.algorithmProperties!.primitive = "magic";
    expect(validateCbom(badPrimitive).valid).toBe(false);
    expect(validateCbom({ ...bom, serialNumber: "not-a-urn" }).valid).toBe(false);
    expect(validateCbom({ ...bom, unexpected: true }).valid).toBe(false);
  });

  test("SHA-256 matches the published test vector", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("helpers", () => {
  test("file names follow <account>_cbom_<YYYYMMDD>_v<version>", () => {
    const date = new Date("2026-12-14T23:59:59Z");
    expect(exportFileName("123456789012", date, "cdx.json")).toBe(
      `123456789012_cbom_20261214_v${TOOL_VERSION}.cdx.json`,
    );
    expect(exportFileName(null, date, "xlsx")).toBe(`account_cbom_20261214_v${TOOL_VERSION}.xlsx`);
  });

  test("the version printed in exports is the package version", () => {
    expect(TOOL_VERSION).toBe(JSON.parse(readFileSync("package.json", "utf8")).version);
  });

  test("security levels", () => {
    expect(nistQuantumLevel("ML-KEM", "768")).toBe(3);
    expect(nistQuantumLevel("ML-DSA", "87")).toBe(5);
    expect(nistQuantumLevel("RSA", "4096")).toBe(0);
    expect(nistQuantumLevel("HMAC", "SHA-256")).toBeUndefined();
    expect(classicalSecurityBits("RSA", "2048")).toBe(112);
    expect(classicalSecurityBits("ECDSA", "P-384")).toBe(192);
    expect(classicalSecurityBits("RSA", "4096")).toBeUndefined();
  });

  test("an RSA key used for encryption is public-key encryption, otherwise a signature", () => {
    const base = scan.findings[0].finding;
    const rsa = { ...base, algorithm: "RSA", parameter: "2048" };
    expect(algorithmPrimitive({ ...rsa, details: { keyUsage: "ENCRYPT_DECRYPT" } })).toBe("pke");
    expect(algorithmPrimitive({ ...rsa, details: { keyUsage: "SIGN_VERIFY" } })).toBe("signature");
    expect(algorithmPrimitive({ ...base, algorithm: "ML-KEM" })).toBe("kem");
    expect(algorithmPrimitive({ ...base, algorithm: null })).toBe("unknown");
  });
});
