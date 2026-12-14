import { CloudFrontClient, paginateListDistributions } from "@aws-sdk/client-cloudfront";
import { collectPages, makeFinding, type Collector } from "@/lib/aws/collectors/shared";

/** "TLSv1.2_2021" → "TLSv1.2"; "TLSv1" and "SSLv3" pass through. */
export function cloudFrontMinimumVersion(policy: string | undefined): string | null {
  if (!policy) return null;
  return policy.split("_")[0];
}

export const cloudFrontCollector: Collector = {
  id: "cloudfront",
  async run(ctx) {
    // CloudFront is a global service with its API in us-east-1.
    const cloudfront = ctx.clients.client(CloudFrontClient, "us-east-1");
    const distributions = (
      await collectPages(paginateListDistributions({ client: cloudfront }, {}))
    ).flatMap((page) => page.DistributionList?.Items ?? []);

    const findings = distributions
      .filter((d) => d.ARN)
      .map((distribution) => {
      const certificate = distribution.ViewerCertificate;
      const policy = certificate?.MinimumProtocolVersion;
      return makeFinding(ctx, "cloudfront", {
        resourceArn: distribution.ARN ?? "",
        resourceName: distribution.Aliases?.Items?.[0] ?? distribution.DomainName ?? "",
        assetType: "protocol",
        purpose: "key_exchange",
        algorithm: null,
        parameter: policy ?? null,
        protocol: "TLS",
        protocolVersion: cloudFrontMinimumVersion(policy),
        exposure: "internet",
        managedBy: "customer",
        evidence: "cloudfront:ListDistributions",
        details: {
          policyName: policy ?? null,
          certificateSource: certificate?.CloudFrontDefaultCertificate
            ? "cloudfront"
            : (certificate?.CertificateSource ?? null),
          enabled: distribution.Enabled,
          aliasCount: distribution.Aliases?.Items?.length ?? 0,
          httpVersion: distribution.HttpVersion ?? null,
        },
      });
    });

    return { findings, skipped: 0 };
  },
};
