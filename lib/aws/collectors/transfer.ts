import {
  DescribeSecurityPolicyCommand,
  DescribeServerCommand,
  TransferClient,
  paginateListServers,
  type DescribedSecurityPolicy,
} from "@aws-sdk/client-transfer";
import { collectPages, makeFinding, mapLimit, type Collector } from "@/lib/aws/collectors/shared";
import type { Finding } from "@/lib/models";

export const transferCollector: Collector = {
  id: "transfer",
  async run(ctx) {
    const transfer = ctx.clients.client(TransferClient, ctx.region);
    const servers = (await collectPages(paginateListServers({ client: transfer }, {}))).flatMap(
      (page) => page.Servers ?? [],
    );

    const policies = new Map<string, Promise<DescribedSecurityPolicy | undefined>>();
    const policyFor = (name: string) => {
      if (!policies.has(name)) {
        policies.set(
          name,
          transfer
            .send(new DescribeSecurityPolicyCommand({ SecurityPolicyName: name }))
            .then((r) => r.SecurityPolicy),
        );
      }
      return policies.get(name)!;
    };

    const { results, failed } = await mapLimit(servers, 4, async (summary) => {
      const { Server: server } = await transfer.send(
        new DescribeServerCommand({ ServerId: summary.ServerId }),
      );
      if (!server?.Arn) return null;
      const policyName = server.SecurityPolicyName ?? null;
      const policy = policyName ? await policyFor(policyName) : undefined;
      const protocols = server.Protocols ?? [];
      const ssh = protocols.includes("SFTP");

      return makeFinding(ctx, "transfer", {
        resourceArn: server.Arn,
        resourceName: server.ServerId ?? server.Arn.split("/").pop() ?? "",
        assetType: "protocol",
        purpose: "key_exchange",
        algorithm: null,
        parameter: policyName,
        protocol: ssh ? "SSH" : "TLS",
        protocolVersion: null,
        exposure:
          server.EndpointType === "PUBLIC"
            ? "internet"
            : server.EndpointType === "VPC_ENDPOINT"
              ? "internal"
              : "unknown",
        managedBy: "customer",
        evidence: "transfer:DescribeSecurityPolicy",
        details: {
          policyName,
          protocols,
          endpointType: server.EndpointType ?? null,
          sshKexs: policy?.SshKexs ?? [],
          sshCiphers: policy?.SshCiphers ?? [],
          sshMacs: policy?.SshMacs ?? [],
          sshHostKeyAlgorithms: policy?.SshHostKeyAlgorithms ?? [],
          tlsCiphers: policy?.TlsCiphers ?? [],
          fips: policy?.Fips ?? null,
        },
      });
    });

    return { findings: results.filter((f): f is Finding => f !== null), skipped: failed };
  },
};
