/** Quantum status values from BUILD_SPEC section 6.2, with how each is displayed. */
export const QUANTUM_STATUSES = [
  "vulnerable",
  "hybrid_pq",
  "pq",
  "symmetric_ok",
  "symmetric_weak",
  "unknown",
] as const;

export type QuantumStatus = (typeof QUANTUM_STATUSES)[number];

export type StatusTone = "vulnerable" | "hybrid" | "pq" | "neutral";

export interface StatusDisplay {
  label: string;
  /** A shape that distinguishes the status without colour. */
  glyph: string;
  tone: StatusTone;
}

export const STATUS_DISPLAY: Record<QuantumStatus, StatusDisplay> = {
  vulnerable: { label: "Quantum-vulnerable", glyph: "▲", tone: "vulnerable" },
  hybrid_pq: { label: "Hybrid post-quantum", glyph: "◆", tone: "hybrid" },
  pq: { label: "Post-quantum", glyph: "●", tone: "pq" },
  symmetric_ok: { label: "Symmetric, adequate", glyph: "■", tone: "neutral" },
  symmetric_weak: { label: "Symmetric, below long-term bar", glyph: "▽", tone: "neutral" },
  unknown: { label: "Not classified", glyph: "?", tone: "neutral" },
};
