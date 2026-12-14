import {
  DescribeLoadBalancerPoliciesCommand,
  ElasticLoadBalancingClient,
  paginateDescribeLoadBalancers,
} from "@aws-sdk/client-elastic-load-balancing";
import {
  collectPages,
  lowestTlsVersion,
  makeFinding,
  mapLimit,
  type Collector,
} from "@/lib/aws/collectors/shared";
import type { Finding } from "@/lib/models";

const TLS_PROTOCOLS = new Set(["HTTPS", "SSL"]);

export const elbClassicCollector: Collector = {
  id: "elb-classic",
  async run(ctx) {
    const elb = ctx.clients.client(ElasticLoadBalancingClient, ctx.region);
    const balancers = (
      await collectPages(paginateDescribeLoadBalancers({ client: elb }, {}))
    ).flatMap((page) => page.LoadBalancerDescriptions ?? []);

    const withTls = balancers.filter((b) =>
      (b.ListenerDescriptions ?? []).some((l) => TLS_PROTOCOLS.has(l.Listener?.Protocol ?? "")),
    );

    const { results, failed } = await mapLimit(withTls, 4, async (balancer) => {
      const name = balancer.LoadBalancerName ?? "";
      const response = await elb.send(
        new DescribeLoadBalancerPoliciesCommand({ LoadBalancerName: name }),
      );
      const negotiation = new Map(
        (response.PolicyDescriptions ?? [])
          .filter((p) => p.PolicyTypeName === "SSLNegotiationPolicyType")
          .map((p) => [p.PolicyName ?? "", p.PolicyAttributeDescriptions ?? []]),
      );

      const findings: Finding[] = [];
      for (const description of balancer.ListenerDescriptions ?? []) {
        const listener = description.Listener;
        if (!listener || !TLS_PROTOCOLS.has(listener.Protocol ?? "")) continue;
        const policyName = (description.PolicyNames ?? []).find((n) => negotiation.has(n));
        const attributes = negotiation.get(policyName ?? "") ?? [];
        const enabled = attributes
          .filter((a) => a.AttributeValue === "true")
          .map((a) => a.AttributeName ?? "");
        const protocols = enabled
          .filter((n) => n.startsWith("Protocol-"))
          .map((n) => n.replace("Protocol-", ""));
        const reference = attributes.find((a) => a.AttributeName === "Reference-Security-Policy");

        findings.push(
          makeFinding(ctx, "elb-classic", {
            resourceArn: `arn:aws:elasticloadbalancing:${ctx.region}:${ctx.accountId}:loadbalancer/${name}#${listener.LoadBalancerPort}`,
            resourceName: `${name}:${listener.LoadBalancerPort}`,
            assetType: "protocol",
            purpose: "key_exchange",
            algorithm: null,
            parameter: reference?.AttributeValue ?? policyName ?? null,
            protocol: "TLS",
            protocolVersion: lowestTlsVersion(protocols),
            exposure:
              balancer.Scheme === "internet-facing"
                ? "internet"
                : balancer.Scheme === "internal"
                  ? "internal"
                  : "unknown",
            managedBy: "customer",
            evidence: "elasticloadbalancing:DescribeLoadBalancerPolicies",
            details: {
              policyName: policyName ?? null,
              referencePolicy: reference?.AttributeValue ?? null,
              protocols,
              ciphers: enabled.filter(
                (n) => !n.startsWith("Protocol-") && n !== "Server-Defined-Cipher-Order",
              ),
              port: listener.LoadBalancerPort,
              listenerProtocol: listener.Protocol,
            },
          }),
        );
      }
      return findings;
    });

    return { findings: results.flat(), skipped: failed };
  },
};
