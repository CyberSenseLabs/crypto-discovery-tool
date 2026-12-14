import { DescribeVpnConnectionsCommand, EC2Client } from "@aws-sdk/client-ec2";
import { makeFinding, type Collector } from "@/lib/aws/collectors/shared";
import type { Finding } from "@/lib/models";

const values = <T extends { Value?: string | number }>(list: T[] | undefined) =>
  (list ?? []).map((item) => item.Value).filter((v) => v !== undefined) as (string | number)[];

export const vpnCollector: Collector = {
  id: "vpn",
  async run(ctx) {
    const ec2 = ctx.clients.client(EC2Client, ctx.region);
    const response = await ec2.send(new DescribeVpnConnectionsCommand({}));

    const findings: Finding[] = [];
    for (const connection of response.VpnConnections ?? []) {
      if (!connection.VpnConnectionId || connection.State === "deleted") continue;
      const tunnels = connection.Options?.TunnelOptions ?? [];
      const privateIp = connection.Options?.OutsideIpAddressType === "PrivateIpv4";

      tunnels.forEach((tunnel, index) => {
        /*
         * DescribeVpnConnections also returns each tunnel's pre-shared key and the
         * customer gateway configuration. Those are secrets: only the named fields
         * below are ever read, and the response object is not passed on.
         */
        const dhGroups = values(tunnel.Phase1DHGroupNumbers);
        const additional = [
          ...(tunnel.Phase1AdditionalKeyExchanges ?? []),
          ...(tunnel.Phase2AdditionalKeyExchanges ?? []),
        ].flatMap((round) => values(round.KeyExchangeMethods));

        findings.push(
          makeFinding(ctx, "vpn", {
            resourceArn: `arn:aws:ec2:${ctx.region}:${ctx.accountId}:vpn-connection/${connection.VpnConnectionId}#tunnel-${index + 1}`,
            resourceName: `${connection.VpnConnectionId} tunnel ${index + 1}`,
            assetType: "protocol",
            purpose: "key_exchange",
            algorithm: dhGroups.length > 0 ? "DH" : null,
            parameter: dhGroups.length > 0 ? `groups ${dhGroups.join(", ")}` : null,
            protocol: "IKE",
            protocolVersion: values(tunnel.IkeVersions).join(", ") || null,
            exposure: privateIp ? "internal" : "internet",
            managedBy: "customer",
            evidence: "ec2:DescribeVpnConnections",
            details: {
              ikeVersions: values(tunnel.IkeVersions),
              phase1Encryption: values(tunnel.Phase1EncryptionAlgorithms),
              phase2Encryption: values(tunnel.Phase2EncryptionAlgorithms),
              phase1Integrity: values(tunnel.Phase1IntegrityAlgorithms),
              phase2Integrity: values(tunnel.Phase2IntegrityAlgorithms),
              phase1DhGroups: dhGroups,
              phase2DhGroups: values(tunnel.Phase2DHGroupNumbers),
              additionalKeyExchanges: additional,
              state: connection.State ?? null,
            },
          }),
        );
      });
    }

    return { findings, skipped: 0 };
  },
};
