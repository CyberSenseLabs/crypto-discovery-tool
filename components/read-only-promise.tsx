export const PROMISES = [
  {
    title: "Read-only",
    detail: "It lists and describes settings. It cannot create, change or delete anything.",
  },
  {
    title: "No AWS keys",
    detail: "Access is through a role you create in your account and can delete at any time.",
  },
  {
    title: "Nothing stored",
    detail: "Results stay in your browser and are gone when you close the tab.",
  },
] as const;

export function ReadOnlyPromise() {
  return (
    <section aria-labelledby="promise-heading" className="flex max-w-sm flex-col gap-6">
      <h1 id="promise-heading" className="display text-2xl">
        What this tool can and cannot do
      </h1>
      <ul className="flex flex-col gap-4">
        {PROMISES.map((promise) => (
          <li key={promise.title} className="border-l-2 border-accent pl-4">
            <p className="font-semibold">{promise.title}</p>
            <p className="text-sm text-muted">{promise.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
