/** The hero: lavender ink drifting and melting, with a few of the rewards floating on top. */
export function InkArt({ drops }: { drops: { symbol: string; name: string; icon?: string; note: string }[] }) {
  const spots = [{ left: "8%", top: "12%" }, { left: "46%", top: "40%", animationDelay: "-2s" }, { left: "14%", top: "70%", animationDelay: "-4s" }];
  return (
    <div className="ink-art" aria-hidden="true">
      <div className="blobs">
        <span className="b" /><span className="b p" /><span className="b" /><span className="b p" /><span className="b" /><span className="b" />
      </div>
      {drops.slice(0, 3).map((d, i) => (
        <div key={d.symbol} className="drop" style={spots[i]}>
          {d.icon ? <img src={d.icon} alt="" /> : <span className="ph" />}
          <span>{d.symbol}<small>{d.note}</small></span>
        </div>
      ))}
    </div>
  );
}
