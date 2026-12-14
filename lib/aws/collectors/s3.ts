import { GetBucketEncryptionCommand, S3Client, paginateListBuckets } from "@aws-sdk/client-s3";
import { collectPages, makeFinding, mapLimit, type Collector } from "@/lib/aws/collectors/shared";

export const s3Collector: Collector = {
  id: "s3",
  async run(ctx) {
    const home = ctx.clients.client(S3Client, "us-east-1");
    const buckets = (await collectPages(paginateListBuckets({ client: home }, {}))).flatMap(
      (page) => page.Buckets ?? [],
    );

    const { results, failed } = await mapLimit(buckets, 5, async (bucket) => {
      const name = bucket.Name ?? "";
      const region = bucket.BucketRegion ?? "us-east-1";
      const s3 = ctx.clients.client(S3Client, region);
      const response = await s3.send(new GetBucketEncryptionCommand({ Bucket: name }));
      const rule = response.ServerSideEncryptionConfiguration?.Rules?.[0];
      const byDefault = rule?.ApplyServerSideEncryptionByDefault;
      return makeFinding(ctx, "s3", {
        region,
        resourceArn: bucket.BucketArn ?? `arn:aws:s3:::${name}`,
        resourceName: name,
        assetType: "algorithm",
        purpose: "encryption_at_rest",
        // Every S3 default encryption mode (AES256, aws:kms, aws:kms:dsse) is AES-256.
        algorithm: byDefault ? "AES" : null,
        parameter: byDefault ? "256" : null,
        protocol: null,
        protocolVersion: null,
        exposure: "internal",
        managedBy: byDefault?.KMSMasterKeyID ? "customer" : "aws",
        evidence: "s3:GetBucketEncryption",
        details: {
          sseAlgorithm: byDefault?.SSEAlgorithm ?? null,
          kmsKeyId: byDefault?.KMSMasterKeyID ?? null,
          bucketKeyEnabled: rule?.BucketKeyEnabled ?? false,
        },
      });
    });

    return { findings: results, skipped: failed };
  },
};
