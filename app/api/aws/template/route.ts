import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireUser } from "@/lib/auth/require-user";

/** Serves the CloudFormation template for the customer role as a download. */
export async function GET() {
  const user = await requireUser();
  if (!user.ok) return user.response;

  const template = await readFile(
    path.join(process.cwd(), "policies", "cloudformation-role.yaml"),
    "utf8",
  );
  return new Response(template, {
    headers: {
      "Content-Type": "application/yaml; charset=utf-8",
      "Content-Disposition": 'attachment; filename="cloudformation-role.yaml"',
      "Cache-Control": "no-store",
    },
  });
}
