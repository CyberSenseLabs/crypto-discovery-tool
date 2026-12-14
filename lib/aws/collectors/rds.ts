import {
  RDSClient,
  paginateDescribeDBClusters,
  paginateDescribeDBInstances,
} from "@aws-sdk/client-rds";
import {
  collectPages,
  makeFinding,
  type AlgorithmFacts,
  type Collector,
} from "@/lib/aws/collectors/shared";
import type { Finding } from "@/lib/models";

/** RDS certificate authority names, for example rds-ca-rsa2048-g1 or rds-ca-ecc384-g1. */
export function rdsCaAlgorithm(identifier: string): AlgorithmFacts {
  const rsa = /rsa(\d{4})/.exec(identifier);
  if (rsa) return { algorithm: "RSA", parameter: rsa[1] };
  const ecc = /ecc(\d{3})/.exec(identifier);
  if (ecc) return { algorithm: "ECDSA", parameter: `P-${ecc[1]}` };
  // The older rds-ca-2019 authority uses RSA 2048.
  if (identifier === "rds-ca-2019") return { algorithm: "RSA", parameter: "2048" };
  return { algorithm: null, parameter: identifier };
}

export const rdsCollector: Collector = {
  id: "rds",
  async run(ctx) {
    const rds = ctx.clients.client(RDSClient, ctx.region);
    const findings: Finding[] = [];

    const atRest = (arn: string, name: string, encrypted: boolean, kmsKeyId: string | undefined, engine: string | undefined, kind: string) =>
      makeFinding(ctx, "rds", {
        resourceArn: arn,
        resourceName: name,
        assetType: "algorithm",
        purpose: "encryption_at_rest",
        // RDS storage encryption is AES-256; without it there is no cipher at all.
        algorithm: encrypted ? "AES" : "none",
        parameter: encrypted ? "256" : null,
        protocol: null,
        protocolVersion: null,
        exposure: "internal",
        managedBy: "customer",
        evidence: kind === "cluster" ? "rds:DescribeDBClusters" : "rds:DescribeDBInstances",
        details: { storageEncrypted: encrypted, kmsKeyId: kmsKeyId ?? null, engine: engine ?? null, kind },
      });

    const clusters = (await collectPages(paginateDescribeDBClusters({ client: rds }, {}))).flatMap(
      (page) => page.DBClusters ?? [],
    );
    for (const cluster of clusters) {
      if (!cluster.DBClusterArn) continue;
      findings.push(
        atRest(cluster.DBClusterArn, cluster.DBClusterIdentifier ?? "", Boolean(cluster.StorageEncrypted), cluster.KmsKeyId, cluster.Engine, "cluster"),
      );
    }

    const instances = (
      await collectPages(paginateDescribeDBInstances({ client: rds }, {}))
    ).flatMap((page) => page.DBInstances ?? []);
    for (const instance of instances) {
      if (!instance.DBInstanceArn) continue;
      const name = instance.DBInstanceIdentifier ?? "";
      // Cluster members inherit storage encryption from the cluster reported above.
      if (!instance.DBClusterIdentifier) {
        findings.push(
          atRest(instance.DBInstanceArn, name, Boolean(instance.StorageEncrypted), instance.KmsKeyId, instance.Engine, "instance"),
        );
      }
      if (instance.CACertificateIdentifier) {
        findings.push(
          makeFinding(ctx, "rds", {
            resourceArn: instance.DBInstanceArn,
            resourceName: name,
            assetType: "certificate",
            purpose: "signature",
            ...rdsCaAlgorithm(instance.CACertificateIdentifier),
            protocol: "TLS",
            protocolVersion: null,
            exposure: instance.PubliclyAccessible ? "internet" : "internal",
            managedBy: "aws",
            evidence: "rds:DescribeDBInstances",
            details: {
              caCertificateIdentifier: instance.CACertificateIdentifier,
              engine: instance.Engine ?? null,
            },
          }),
        );
      }
    }

    return { findings, skipped: 0 };
  },
};
