const PROMISES = [
  "Read-only. The tool can list and describe settings; it cannot change anything.",
  "No AWS keys. Access is through a role you create and can delete at any time.",
  "Nothing stored. Scan results stay in your browser and are gone when you close the tab.",
];

export function ReadOnlyPromise() {
  return (
    <section
      aria-labelledby="promise-heading"
      className="flex max-w-sm flex-col gap-4"
    >
      <p className="font-mono text-xs uppercase tracking-widest text-accent">
        Lattice
      </p>
      <h1 id="promise-heading" className="text-2xl font-semibold tracking-tight">
        What this tool can and cannot do
      </h1>
      <ul className="flex flex-col gap-3 text-sm text-muted">
        {PROMISES.map((line) => (
          <li key={line} className="border-l-2 border-accent pl-3">
            {line}
          </li>
        ))}
      </ul>
    </section>
  );
}
