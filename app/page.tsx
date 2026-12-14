import { Lattice } from "@/components/lattice";
import { PROMISES } from "@/components/read-only-promise";
import { Wordmark } from "@/components/site-header";
import { AlgorithmChip, StatusLegend } from "@/components/ui/algorithm-chip";
import { ButtonLink } from "@/components/ui/button";
import { readOnlyAccess, readOnlyActionCount } from "@/lib/aws-access";
import type { QuantumStatus } from "@/lib/quantum-status";

const OUTPUTS = [
  {
    name: "Readiness dashboard",
    detail: "How many of your endpoints already offer post-quantum key exchange, and what to fix first.",
  },
  {
    name: "Printable report",
    detail: "An A4 report with an executive summary, priority actions and the full inventory.",
  },
  {
    name: "CycloneDX CBOM",
    detail: "A cryptographic bill of materials as CycloneDX 1.6 JSON, validated before download.",
  },
  {
    name: "Excel workbook",
    detail: "The same inventory as sheets for algorithms, keys, certificates and protocols.",
  },
];

const EXAMPLES: {
  resource: string;
  use: string;
  algorithm: string;
  status: QuantumStatus;
}[] = [
  { resource: "Load balancer listener", use: "Key exchange", algorithm: "X25519", status: "vulnerable" },
  { resource: "Load balancer listener", use: "Key exchange", algorithm: "X25519MLKEM768", status: "hybrid_pq" },
  { resource: "Certificate", use: "Signature", algorithm: "RSA-2048", status: "vulnerable" },
  { resource: "Signing key", use: "Signature", algorithm: "ML-DSA-65", status: "pq" },
  { resource: "Storage bucket", use: "Encryption at rest", algorithm: "AES-256", status: "symmetric_ok" },
];

const STEPS = [
  {
    title: "Create a read-only role",
    detail: "Add a role to your AWS account from our template. It trusts this tool only with your own external ID.",
  },
  {
    title: "Confirm the account",
    detail: "The tool assumes the role and shows the account number for you to check.",
  },
  {
    title: "Run the scan",
    detail: "Choose regions and watch each service report in as it finishes.",
  },
  {
    title: "Download the results",
    detail: "Take the report and the CBOM with you. Closing the tab discards everything.",
  },
];

export default function Page() {
  const access = readOnlyAccess();

  return (
    <div className="flex flex-1 flex-col">
      <header className="absolute inset-x-0 top-0 z-10 flex items-center justify-between px-6 py-5 md:px-10">
        <Wordmark />
        <ButtonLink href="/sign-in" variant="quiet">
          Sign in
        </ButtonLink>
      </header>

      <main>
        <section className="relative isolate flex min-h-[38rem] items-center overflow-hidden border-b border-line px-6 pt-28 pb-20 md:min-h-[44rem] md:px-10">
          <Lattice className="absolute inset-0 -z-10 h-full w-full opacity-45 md:opacity-100 [mask-image:linear-gradient(to_right,transparent_5%,black_60%)]" />
          <div className="flex max-w-6xl flex-col gap-7">
            <h1 className="display text-3xl sm:text-4xl xl:text-5xl">
              Find the cryptography{" "}
              <br className="hidden md:block" />a quantum computer will break
            </h1>
            <p className="max-w-xl text-lg text-muted">
              Lattice reads the cryptographic settings in your AWS account through a
              read-only role. It shows which keys, certificates and connections still
              depend on RSA and elliptic curves, and which have moved to ML-KEM.
            </p>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/sign-in">Sign in to scan an account</ButtonLink>
              <ButtonLink href="#access" variant="quiet">
                See the access it needs
              </ButtonLink>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="outputs-heading"
          className="grid gap-12 border-b border-line px-6 py-20 md:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20"
        >
          <div className="flex flex-col gap-8">
            <h2 id="outputs-heading" className="display text-3xl">
              What you get from a scan
            </h2>
            <dl className="flex flex-col gap-5">
              {OUTPUTS.map((output) => (
                <div key={output.name}>
                  <dt className="font-semibold">{output.name}</dt>
                  <dd className="max-w-md text-sm text-muted">{output.detail}</dd>
                </div>
              ))}
            </dl>
          </div>

          <figure className="flex flex-col gap-4 self-start border border-line bg-surface p-5 md:p-6">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted">
                  <tr className="border-b border-line">
                    <th scope="col" className="pr-4 pb-2 font-medium">Resource</th>
                    <th scope="col" className="pr-4 pb-2 font-medium">Used for</th>
                    <th scope="col" className="pb-2 font-medium">Algorithm</th>
                  </tr>
                </thead>
                <tbody>
                  {EXAMPLES.map((row) => (
                    <tr key={row.resource + row.algorithm} className="border-b border-line/60 last:border-0">
                      <td className="py-2.5 pr-4">{row.resource}</td>
                      <td className="py-2.5 pr-4 text-muted">{row.use}</td>
                      <td className="py-2.5">
                        <AlgorithmChip name={row.algorithm} status={row.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <StatusLegend statuses={["vulnerable", "hybrid_pq", "pq", "symmetric_ok"]} />
            <figcaption className="text-xs text-muted">
              Example findings, not from a real account.
            </figcaption>
          </figure>
        </section>

        <section
          id="access"
          aria-labelledby="access-heading"
          className="grid scroll-mt-8 gap-12 border-b border-line px-6 py-20 md:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20"
        >
          <div className="flex flex-col gap-8">
            <h2 id="access-heading" className="display text-3xl">
              The access it needs, in full
            </h2>
            <ul className="flex flex-col gap-4">
              {PROMISES.map((promise) => (
                <li key={promise.title} className="border-l-2 border-accent pl-4">
                  <p className="font-semibold">{promise.title}</p>
                  <p className="max-w-md text-sm text-muted">{promise.detail}</p>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">
              The role allows these {readOnlyActionCount()} actions and no others. None
              of them returns a key or a secret.
            </p>
            <dl className="grid gap-x-8 gap-y-4 border border-line bg-surface p-5 sm:grid-cols-2 md:p-6">
              {access.map((group) => (
                <div key={group.service}>
                  <dt className="text-sm font-semibold">{group.service}</dt>
                  <dd className="font-mono text-xs leading-relaxed text-muted">
                    {group.actions.join(", ")}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="steps-heading" className="px-6 py-20 md:px-10">
          <h2 id="steps-heading" className="display text-3xl">
            How a scan works
          </h2>
          <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex flex-col gap-2 border-t border-line pt-4">
                <span aria-hidden="true" className="font-mono text-sm text-accent">
                  {index + 1}
                </span>
                <p className="font-semibold">{step.title}</p>
                <p className="text-sm text-muted">{step.detail}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t border-line px-6 py-6 text-xs text-muted md:px-10">
        Lattice is a proof of concept. This site loads no third-party trackers or fonts.
      </footer>
    </div>
  );
}
