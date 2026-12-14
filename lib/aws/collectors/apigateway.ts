import { APIGatewayClient, paginateGetDomainNames } from "@aws-sdk/client-api-gateway";
import { ApiGatewayV2Client, GetDomainNamesCommand } from "@aws-sdk/client-apigatewayv2";
import { collectPages, makeFinding, type Collector } from "@/lib/aws/collectors/shared";
import type { Finding } from "@/lib/models";

/** "TLS_1_2" → "TLSv1.2"; "SecurityPolicy_TLS13_1_2_2021_06" → "TLSv1.2" (its floor). */
export function apiGatewayMinimumVersion(policy: string | undefined): string | null {
  if (!policy) return null;
  const legacy = /^TLS_(\d)_(\d)$/.exec(policy);
  if (legacy) return `TLSv${legacy[1]}.${legacy[2]}`;
  const enhanced = /^SecurityPolicy_TLS(\d)(\d)(?:_(\d)_(\d))?_/.exec(policy);
  if (!enhanced) return null;
  return enhanced[3] ? `TLSv${enhanced[3]}.${enhanced[4]}` : `TLSv${enhanced[1]}.${enhanced[2]}`;
}

export const apiGatewayCollector: Collector = {
  id: "apigateway",
  async run(ctx) {
    const byDomain = new Map<string, Finding>();
    let failures = 0;
    let firstError: unknown;

    // REST API custom domains (v1). These carry the detailed security policy names.
    try {
      const v1 = ctx.clients.client(APIGatewayClient, ctx.region);
      const domains = (await collectPages(paginateGetDomainNames({ client: v1 }, {}))).flatMap(
        (page) => page.items ?? [],
      );
      for (const domain of domains) {
        if (!domain.domainName) continue;
        const types = domain.endpointConfiguration?.types ?? [];
        byDomain.set(
          domain.domainName,
          makeFinding(ctx, "apigateway", {
            resourceArn:
              domain.domainNameArn ??
              `arn:aws:apigateway:${ctx.region}::/domainnames/${domain.domainName}`,
            resourceName: domain.domainName,
            assetType: "protocol",
            purpose: "key_exchange",
            algorithm: null,
            parameter: domain.securityPolicy ?? null,
            protocol: "TLS",
            protocolVersion: apiGatewayMinimumVersion(domain.securityPolicy),
            exposure: types.includes("PRIVATE") ? "internal" : "internet",
            managedBy: "customer",
            evidence: "apigateway:GetDomainNames",
            details: {
              policyName: domain.securityPolicy ?? null,
              endpointTypes: types,
              endpointAccessMode: domain.endpointAccessMode ?? null,
              mutualTls: Boolean(domain.mutualTlsAuthentication?.truststoreUri),
            },
          }),
        );
      }
    } catch (error) {
      failures += 1;
      firstError = error;
    }

    // HTTP and WebSocket API custom domains (v2). Regional domains appear in both lists.
    try {
      const v2 = ctx.clients.client(ApiGatewayV2Client, ctx.region);
      let token: string | undefined;
      do {
        const page = await v2.send(new GetDomainNamesCommand({ NextToken: token }));
        for (const domain of page.Items ?? []) {
          if (!domain.DomainName || byDomain.has(domain.DomainName)) continue;
          const config = domain.DomainNameConfigurations?.[0];
          byDomain.set(
            domain.DomainName,
            makeFinding(ctx, "apigateway", {
              resourceArn:
                domain.DomainNameArn ??
                `arn:aws:apigateway:${ctx.region}::/domainnames/${domain.DomainName}`,
              resourceName: domain.DomainName,
              assetType: "protocol",
              purpose: "key_exchange",
              algorithm: null,
              parameter: config?.SecurityPolicy ?? null,
              protocol: "TLS",
              protocolVersion: apiGatewayMinimumVersion(config?.SecurityPolicy),
              exposure: "internet",
              managedBy: "customer",
              evidence: "apigateway:GetDomainNames",
              details: {
                policyName: config?.SecurityPolicy ?? null,
                endpointTypes: config?.EndpointType ? [config.EndpointType] : [],
                mutualTls: Boolean(domain.MutualTlsAuthentication?.TruststoreUri),
              },
            }),
          );
        }
        token = page.NextToken;
      } while (token);
    } catch (error) {
      failures += 1;
      // If neither API can be read, the service is a coverage gap.
      if (failures === 2) throw firstError ?? error;
    }

    return { findings: [...byDomain.values()], skipped: failures };
  },
};
