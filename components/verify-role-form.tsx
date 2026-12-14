"use client";

import { useState, type FormEvent } from "react";
import { ButtonLink } from "@/components/ui/button";
import { parseCustomerRoleArn } from "@/lib/aws/role-arn";

type State =
  | { step: "idle" }
  | { step: "checking" }
  | { step: "verified"; accountId: string; mode: "live" | "mock" }
  | { step: "confirmed"; accountId: string }
  | { step: "error"; message: string };

const ERRORS: Record<string, string> = {
  invalid_role_arn:
    "That is not a CryptoDiscoveryReadOnly role ARN. It should look like arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly.",
  assume_role_failed:
    "The role could not be assumed. Check that the role exists, that its trust policy names the tool role above, and that it uses your external ID exactly.",
  account_mismatch:
    "The role answered from a different account than the one in its ARN. Check the ARN and try again.",
  aws_not_configured:
    "This site has not been given its AWS identity yet, so it cannot reach any account.",
  external_id_missing: "Reload this page to get your external ID, then try again.",
};

export function VerifyRoleForm({ savedRoleArn }: { savedRoleArn: string | null }) {
  const [roleArn, setRoleArn] = useState(savedRoleArn ?? "");
  const [state, setState] = useState<State>({ step: "idle" });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!parseCustomerRoleArn(roleArn)) {
      setState({ step: "error", message: ERRORS.invalid_role_arn });
      return;
    }
    setState({ step: "checking" });
    try {
      const response = await fetch("/api/aws/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleArn: roleArn.trim() }),
      });
      const data = await response.json();
      if (!response.ok) {
        setState({
          step: "error",
          message: ERRORS[data.error] ?? "The check failed. Try again in a moment.",
        });
        return;
      }
      setState({ step: "verified", accountId: data.accountId, mode: data.mode });
    } catch {
      setState({ step: "error", message: "The check failed. Try again in a moment." });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <form onSubmit={submit} className="flex flex-col gap-2" noValidate>
        <label htmlFor="role-arn" className="text-sm font-semibold">
          Role ARN
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            id="role-arn"
            name="roleArn"
            value={roleArn}
            onChange={(e) => {
              setRoleArn(e.target.value);
              setState({ step: "idle" });
            }}
            placeholder="arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly"
            autoComplete="off"
            spellCheck={false}
            aria-describedby="role-arn-status"
            className="min-w-0 flex-1 border border-line bg-ink px-3 py-2.5 font-mono text-sm placeholder:text-muted/60"
          />
          <button
            type="submit"
            disabled={state.step === "checking"}
            className="rounded-sm bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground hover:bg-foreground disabled:opacity-60"
          >
            {state.step === "checking" ? "Checking role" : "Check role"}
          </button>
        </div>
      </form>

      <div id="role-arn-status" role="status" aria-live="polite">
        {state.step === "error" && (
          <p className="border-l-2 border-vulnerable pl-4 text-sm">
            <span className="font-semibold">Not connected. </span>
            {state.message}
          </p>
        )}

        {state.step === "verified" && (
          <div className="flex flex-col gap-4 border border-line bg-ink p-5">
            <p className="text-sm text-muted">The role answered from AWS account</p>
            <p className="font-mono text-2xl tracking-wide">{state.accountId}</p>
            {state.mode === "mock" && (
              <p className="text-sm text-hybrid">
                <span aria-hidden="true">◆ </span>
                Demonstration mode: no AWS call was made. This is a fixed example
                account, not yours.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  setState({ step: "confirmed", accountId: state.accountId })
                }
                className="rounded-sm bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground hover:bg-foreground"
              >
                Yes, this is my account
              </button>
              <button
                type="button"
                onClick={() => setState({ step: "idle" })}
                className="rounded-sm border border-line px-4 py-2.5 text-sm font-semibold hover:border-muted"
              >
                No, change the role
              </button>
            </div>
          </div>
        )}

        {state.step === "confirmed" && (
          <div className="flex flex-col items-start gap-4 border-l-2 border-pq pl-4">
            <p className="text-sm">
              <span className="font-semibold">Connected to {state.accountId}.</span>
            </p>
            <ButtonLink href="/scan">Set up a scan</ButtonLink>
          </div>
        )}
      </div>
    </div>
  );
}
