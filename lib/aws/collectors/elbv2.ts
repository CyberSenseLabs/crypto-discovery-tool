import {
  DescribeSSLPoliciesCommand,
  ElasticLoadBalancingV2Client,
  paginateDescribeListeners,
  paginateDescribeLoadBalancers,
  type SslPolicy,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import {
  collectPages,
  lowestTlsVersion,
  makeFinding,
  mapLimit,
  type Collector,
} from "@/lib/aws/collectors/shared";
import { TLS_POLICY_GROUPS_CHECKED_ON, elbPostQuantumGroups } from "@/lib/aws/tls-policies";

const TLS_PROTOCOLS = new Set(["HTTPS", "TLS"]);

export const elbv2Collector: Collector = {
  id: "elbv2",
  async run(ctx) {
    const elb = ctx.clients.client(ElasticLoadBalancingV2Client, ctx.region);
    const balancers = (
      await collectPages(paginateDescribeLoadBalancers({ client: elb }, {}))
    ).flatMap((page) => page.LoadBalancers ?? []);

    const { results, failed } = await mapLimit(balancers, 4, async (balancer) => {
      const listeners = (
        await collectPages(
          paginateDescribeListeners(
            { client: elb },
            { LoadBalancerArn: balancer.LoadBalancerArn },
          ),
        )
      ).flatMap((page) => page.Listeners ?? []);
      return listeners
        .filter((l) => l.ListenerArn && TLS_PROTOCOLS.has(l.Protocol ?? ""))
        .map((listener) => ({ balancer, listener }));
    });
    const tlsListeners = results.flat();

    // Look up each distinct policy once to get its protocols and ciphers.
    const policies = new Map<string, SslPolicy>();
    const names = [...new Set(tlsListeners.map((l) => l.listener.SslPolicy).filter(Boolean))] as string[];
    let policyFailures = 0;
    for (let i = 0; i < names.length; i += 20) {
      try {
        const response = await elb.send(
          new DescribeSSLPoliciesCommand({ Names: names.slice(i, i + 20) }),
        );
        for (const policy of response.SslPolicies ?? []) {
          if (policy.Name) policies.set(policy.Name, policy);
        }
      } catch {
        policyFailures += 1;
      }
    }

    const findings = tlsListeners.map(({ balancer, listener }) => {
      const policy = policies.get(listener.SslPolicy ?? "");
      const protocols = policy?.SslProtocols ?? [];
      // The API does not return key exchange groups: they come from a checked table.
      const postQuantum = elbPostQuantumGroups(listener.SslPolicy);
      return makeFinding(ctx, "elbv2", {
        resourceArn: listener.ListenerArn!,
        resourceName: `${balancer.LoadBalancerName ?? "load balancer"}:${listener.Port ?? ""}`,
        assetType: "protocol",
        purpose: "key_exchange",
        algorithm: null,
        parameter: listener.SslPolicy ?? null,
        protocol: "TLS",
        protocolVersion: lowestTlsVersion(protocols),
        exposure:
          balancer.Scheme === "internet-facing"
            ? "internet"
            : balancer.Scheme === "internal"
              ? "internal"
              : "unknown",
        managedBy: "customer",
        evidence: "elasticloadbalancing:DescribeListeners",
        details: {
          policyName: listener.SslPolicy ?? null,
          protocols,
          ciphers: (policy?.Ciphers ?? []).map((c) => c.Name).filter(Boolean),
          postQuantumKeyExchange: postQuantum?.kind ?? null,
          postQuantumGroups: postQuantum?.groups ?? [],
          classicalFallbackGroups: postQuantum?.fallback ?? [],
          groupsCheckedOn: postQuantum ? TLS_POLICY_GROUPS_CHECKED_ON : null,
          port: listener.Port ?? null,
          listenerProtocol: listener.Protocol ?? null,
          loadBalancerType: balancer.Type ?? null,
        },
      });
    });

    return { findings, skipped: failed + policyFailures };
  },
};
