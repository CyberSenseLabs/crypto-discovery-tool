import type { SignatureReadiness } from "@/lib/readiness";

/** The second readiness figure, for signatures and certificates, as a short panel. */
export function SignatureReadinessPanel({ figure }: { figure: SignatureReadiness }) {
  const share = figure.total === 0 ? 0 : (figure.ready / figure.total) * 100;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <h3 className="font-semibold">Signatures and certificates</h3>
      {figure.percent === null ? (
        <p className="text-muted">
          No customer-managed signing keys or certificates were found, so there is no figure.
        </p>
      ) : (
        <>
          <p>
            <span className="font-mono text-lg">{figure.percent}%</span>{" "}
            <span className="text-muted">
              ({figure.ready} of {figure.total}) of customer-managed signing keys, certificates
              and certificate authorities use ML-DSA-65 or ML-DSA-87.
            </span>
          </p>
          <div
            role="img"
            aria-label={`${figure.ready} of ${figure.total} customer-managed signing keys and certificates use ML-DSA-65 or ML-DSA-87`}
            className="flex h-2 overflow-hidden rounded-sm bg-raised"
          >
            <span style={{ width: `${share}%` }} className="bg-accent" />
          </div>
        </>
      )}
      {figure.awsManaged > 0 && (
        <p className="text-muted">
          {figure.awsManaged} AWS-managed {figure.awsManaged === 1 ? "certificate is" : "certificates are"}{" "}
          not counted, because AWS chooses the algorithm.
        </p>
      )}
    </div>
  );
}
