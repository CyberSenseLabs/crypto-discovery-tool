import {
  ACMClient,
  DescribeCertificateCommand,
  paginateListCertificates,
} from "@aws-sdk/client-acm";
import {
  certificateKeyAlgorithm,
  collectPages,
  makeFinding,
  mapLimit,
  type Collector,
} from "@/lib/aws/collectors/shared";
import type { Finding } from "@/lib/models";

// Without this filter ListCertificates returns RSA 1024 and 2048 certificates only.
const ALL_KEY_TYPES = [
  "RSA_1024",
  "RSA_2048",
  "RSA_3072",
  "RSA_4096",
  "EC_prime256v1",
  "EC_secp384r1",
  "EC_secp521r1",
] as const;

export const acmCollector: Collector = {
  id: "acm",
  async run(ctx) {
    const acm = ctx.clients.client(ACMClient, ctx.region);
    const summaries = (
      await collectPages(
        paginateListCertificates({ client: acm }, { Includes: { keyTypes: [...ALL_KEY_TYPES] } }),
      )
    ).flatMap((page) => page.CertificateSummaryList ?? []);

    const { results, failed } = await mapLimit(summaries, 5, async (summary) => {
      const { Certificate: cert } = await acm.send(
        new DescribeCertificateCommand({ CertificateArn: summary.CertificateArn }),
      );
      if (!cert?.CertificateArn) return null;
      return makeFinding(ctx, "acm", {
        resourceArn: cert.CertificateArn,
        resourceName: cert.DomainName ?? cert.CertificateArn.split("/").pop() ?? "",
        assetType: "certificate",
        purpose: "signature",
        ...certificateKeyAlgorithm(cert.KeyAlgorithm),
        protocol: null,
        protocolVersion: null,
        exposure: "unknown",
        managedBy: cert.Type === "AMAZON_ISSUED" ? "aws" : "customer",
        evidence: "acm:DescribeCertificate",
        details: {
          keyAlgorithm: cert.KeyAlgorithm ?? null,
          signatureAlgorithm: cert.SignatureAlgorithm ?? null,
          status: cert.Status ?? null,
          type: cert.Type ?? null,
          notAfter: cert.NotAfter?.toISOString() ?? null,
          inUseByCount: cert.InUseBy?.length ?? 0,
        },
      });
    });

    return { findings: results.filter((f): f is Finding => f !== null), skipped: failed };
  },
};
