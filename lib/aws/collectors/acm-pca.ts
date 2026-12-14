import { ACMPCAClient, paginateListCertificateAuthorities } from "@aws-sdk/client-acm-pca";
import {
  certificateKeyAlgorithm,
  collectPages,
  makeFinding,
  type Collector,
} from "@/lib/aws/collectors/shared";

export const acmPcaCollector: Collector = {
  id: "acm-pca",
  async run(ctx) {
    const pca = ctx.clients.client(ACMPCAClient, ctx.region);
    const authorities = (
      await collectPages(paginateListCertificateAuthorities({ client: pca }, {}))
    ).flatMap((page) => page.CertificateAuthorities ?? []);

    const findings = authorities
      .filter((ca) => ca.Arn && ca.Status !== "DELETED")
      .map((ca) => {
        const config = ca.CertificateAuthorityConfiguration;
        return makeFinding(ctx, "acm-pca", {
          resourceArn: ca.Arn!,
          resourceName: config?.Subject?.CommonName ?? ca.Arn!.split("/").pop() ?? "",
          assetType: "certificate",
          purpose: "signature",
          ...certificateKeyAlgorithm(config?.KeyAlgorithm),
          protocol: null,
          protocolVersion: null,
          exposure: "internal",
          managedBy: "customer",
          evidence: "acm-pca:ListCertificateAuthorities",
          details: {
            keyAlgorithm: config?.KeyAlgorithm ?? null,
            signingAlgorithm: config?.SigningAlgorithm ?? null,
            status: ca.Status ?? null,
            type: ca.Type ?? null,
            notAfter: ca.NotAfter?.toISOString() ?? null,
          },
        });
      });

    return { findings, skipped: 0 };
  },
};
