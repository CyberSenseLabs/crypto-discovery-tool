import { DescribeRegionsCommand, EC2Client } from "@aws-sdk/client-ec2";
import type { ClientProvider } from "@/lib/aws/clients";
import { stsRegion } from "@/lib/aws/config";

export const REGION_NAME = /^[a-z]{2}(-[a-z]+)+-\d$/;

/** The regions enabled for the account. Disabled opt-in regions are not returned. */
export async function listEnabledRegions(clients: ClientProvider): Promise<string[]> {
  const ec2 = clients.client(EC2Client, stsRegion());
  const response = await ec2.send(new DescribeRegionsCommand({ AllRegions: false }));
  return (response.Regions ?? [])
    .map((r) => r.RegionName ?? "")
    .filter((name) => REGION_NAME.test(name))
    .sort();
}
