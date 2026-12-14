import {
  DescribeKeyCommand,
  KMSClient,
  paginateListAliases,
  paginateListKeys,
} from "@aws-sdk/client-kms";
import {
  collectPages,
  makeFinding,
  mapLimit,
  type AlgorithmFacts,
  type Collector,
} from "@/lib/aws/collectors/shared";
import type { Finding } from "@/lib/models";

/** KMS key specs and what they are, by usage. */
export function kmsAlgorithm(keySpec: string, keyUsage: string): AlgorithmFacts {
  if (keySpec === "SYMMETRIC_DEFAULT") return { algorithm: "AES", parameter: "256" };
  if (keySpec.startsWith("RSA_")) return { algorithm: "RSA", parameter: keySpec.slice(4) };
  if (keySpec.startsWith("HMAC_")) return { algorithm: "HMAC", parameter: `SHA-${keySpec.slice(5)}` };
  if (keySpec.startsWith("ML_DSA_")) return { algorithm: "ML-DSA", parameter: keySpec.slice(7) };
  if (keySpec.startsWith("ML_KEM_")) return { algorithm: "ML-KEM", parameter: keySpec.slice(7) };
  if (keySpec === "ECC_NIST_EDWARDS25519") return { algorithm: "EdDSA", parameter: "Ed25519" };
  if (keySpec === "ECC_SECG_P256K1") return { algorithm: "ECDSA", parameter: "secp256k1" };
  if (keySpec.startsWith("ECC_NIST_P")) {
    return {
      algorithm: keyUsage === "KEY_AGREEMENT" ? "ECDH" : "ECDSA",
      parameter: `P-${keySpec.slice(10)}`,
    };
  }
  return { algorithm: keySpec, parameter: null };
}

const PURPOSE: Record<string, Finding["purpose"]> = {
  ENCRYPT_DECRYPT: "encryption_at_rest",
  SIGN_VERIFY: "signature",
  GENERATE_VERIFY_MAC: "hash",
  KEY_AGREEMENT: "key_exchange",
  ENCAPSULATE_DECAPSULATE: "key_exchange",
};

export const kmsCollector: Collector = {
  id: "kms",
  async run(ctx) {
    const kms = ctx.clients.client(KMSClient, ctx.region);
    const keys = (await collectPages(paginateListKeys({ client: kms }, {}))).flatMap(
      (page) => page.Keys ?? [],
    );

    // Aliases are a convenience for naming; losing them is not a coverage gap.
    const aliases = new Map<string, string>();
    try {
      for await (const page of paginateListAliases({ client: kms }, {})) {
        for (const alias of page.Aliases ?? []) {
          if (alias.TargetKeyId && alias.AliasName) aliases.set(alias.TargetKeyId, alias.AliasName);
        }
      }
    } catch {
      /* names fall back to key IDs */
    }

    const { results, failed } = await mapLimit(keys, 5, async (key) => {
      const { KeyMetadata: meta } = await kms.send(new DescribeKeyCommand({ KeyId: key.KeyId }));
      if (!meta?.KeySpec || !meta.Arn) return null;
      return makeFinding(ctx, "kms", {
        resourceArn: meta.Arn,
        resourceName: aliases.get(meta.KeyId ?? "") ?? meta.KeyId ?? "",
        assetType: "key",
        purpose: PURPOSE[meta.KeyUsage ?? ""] ?? "encryption_at_rest",
        ...kmsAlgorithm(meta.KeySpec, meta.KeyUsage ?? ""),
        protocol: null,
        protocolVersion: null,
        exposure: "internal",
        managedBy: meta.KeyManager === "AWS" ? "aws" : "customer",
        evidence: "kms:DescribeKey",
        details: {
          keySpec: meta.KeySpec,
          keyUsage: meta.KeyUsage ?? null,
          origin: meta.Origin ?? null,
          state: meta.KeyState ?? null,
          multiRegion: meta.MultiRegion ?? false,
        },
      });
    });

    return { findings: results.filter((f): f is Finding => f !== null), skipped: failed };
  },
};
