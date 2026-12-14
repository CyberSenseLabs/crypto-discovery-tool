import { acmCollector } from "@/lib/aws/collectors/acm";
import { acmPcaCollector } from "@/lib/aws/collectors/acm-pca";
import { apiGatewayCollector } from "@/lib/aws/collectors/apigateway";
import { cloudFrontCollector } from "@/lib/aws/collectors/cloudfront";
import { elbClassicCollector } from "@/lib/aws/collectors/elb-classic";
import { elbv2Collector } from "@/lib/aws/collectors/elbv2";
import { kmsCollector } from "@/lib/aws/collectors/kms";
import { rdsCollector } from "@/lib/aws/collectors/rds";
import { s3Collector } from "@/lib/aws/collectors/s3";
import type { Collector } from "@/lib/aws/collectors/shared";
import { transferCollector } from "@/lib/aws/collectors/transfer";
import { vpnCollector } from "@/lib/aws/collectors/vpn";
import type { ServiceId } from "@/lib/scan/services";

/** Every finding-producing collector. CloudTrail is handled separately in the scan runner. */
export const COLLECTORS: Record<Exclude<ServiceId, "cloudtrail">, Collector> = {
  kms: kmsCollector,
  acm: acmCollector,
  "acm-pca": acmPcaCollector,
  elbv2: elbv2Collector,
  "elb-classic": elbClassicCollector,
  apigateway: apiGatewayCollector,
  vpn: vpnCollector,
  rds: rdsCollector,
  transfer: transferCollector,
  cloudfront: cloudFrontCollector,
  s3: s3Collector,
};
