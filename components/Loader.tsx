/** Three drops of ink melting into each other. Pure CSS, so it works in Server Components and loading.tsx. */
export function Loader({ label = "Loading" }: { label?: string | null }) {
  return (
    <span className="loader" {...(label ? { role: "status" } : { "aria-hidden": true })}>
      <i /><i /><i />
      {label && <span className="sr">{label}</span>}
    </span>
  );
}

export function PageLoader({ label = "Loading" }: { label?: string }) {
  return <div className="page-loader"><Loader label={label} /></div>;
}
