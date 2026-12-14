import { installReadOnlyGuard } from "@/lib/aws/read-only-guard";

/**
 * The only way application code creates an AWS SDK client. The read-only guard is
 * always installed and cannot be widened from here.
 */
export function createReadOnlyClient<Config, Client>(
  ClientClass: new (config: Config) => Client,
  config: Config,
): Client {
  return installReadOnlyGuard(new ClientClass(config));
}
