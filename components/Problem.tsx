/** An error or a done message passed back to an admin page in its URL (?e= / ?ok=). */
export function Problem({ message }: { message?: string }) {
  if (!message) return null;
  return <div className="notice bad" role="alert" style={{ overflowWrap: "anywhere" }}>{message}</div>;
}
export function Done({ message }: { message?: string }) {
  if (!message) return null;
  return <div className="notice ok" role="status" style={{ overflowWrap: "anywhere" }}>{message}</div>;
}
