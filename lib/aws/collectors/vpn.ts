import {
  DescribeVpnConnectionsCommand,
  EC2Client,
  type VpnAdditionalKeyExchange,
} from "@aws-sdk/client-ec2";
import { makeFinding, type Collector } from "@/lib/aws/collectors/shared";
import type { Finding } from "@/lib/models";

const values = <T extends { Value?: string | number }>(list: T[] | undefined) =>
  (list ?? []).map((item) => item.Value).filter((v) => v !== undefined) as (string | number)[];

/** IKEv2 additional key exchange methods that are ML-KEM: 35 (512), 36 (768), 37 (1024). */
const ML_KEM_METHODS = new Set([35, 36, 37]);

/** Every method a phase's additional rounds (RFC 9370) permit. */
const roundMethods = (rounds: VpnAdditionalKeyExchange[] | undefined) =>
  (rounds ?? []).flatMap((round) => values(round.KeyExchangeMethods));

/**
 * True when a phase cannot complete without ML-KEM: it has a round marked required
 * whose only permitted methods are ML-KEM. An optional round, or a required round
 * that also permits a Diffie-Hellman group, lets the tunnel come up without it.
 */
export function mlKemRequired(rounds: VpnAdditionalKeyExchange[] | undefined): boolean {
  return (rounds ?? []).some((round) => {
    const methods = values(round.KeyExchangeMethods).map(Number);
    return (
      round.Requirement === "required" &&
      methods.length > 0 &&
      methods.every((method) => ML_KEM_METHODS.has(method))
    );
  });
}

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
        const phase1Additional = roundMethods(tunnel.Phase1AdditionalKeyExchanges);
        const phase2Additional = roundMethods(tunnel.Phase2AdditionalKeyExchanges);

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
              // Both phases together, then each phase on its own.
              additionalKeyExchanges: [...new Set([...phase1Additional, ...phase2Additional])],
              phase1AdditionalKeyExchanges: phase1Additional,
              phase2AdditionalKeyExchanges: phase2Additional,
              phase1MlKemRequired: mlKemRequired(tunnel.Phase1AdditionalKeyExchanges),
              phase2MlKemRequired: mlKemRequired(tunnel.Phase2AdditionalKeyExchanges),
              state: connection.State ?? null,
            },
          }),
        );
      });
    }

    return { findings, skipped: 0 };
  },
};
