/**
 * CASH OVER TIME: what it was (solid) and where it's heading (dashed), one
 * line, the zero line marked when the forecast dips under it. Plain SVG,
 * drawn on the server; scales to its box.
 */
export function CashChart({ actual, forecast, label }: { actual: { day: string; paise: number }[]; forecast: { day: string; paise: number }[]; label: string }) {
  const all = [...actual, ...forecast];
  if (!all.length) return null;
  const W = 640;
  const H = 180;
  const PAD = 8;
  const values = all.map((p) => p.paise);
  const lo = Math.min(0, ...values);
  const hi = Math.max(1, ...values);
  const n = all.length - 1 || 1;
  const x = (i: number) => PAD + (i / n) * (W - PAD * 2);
  const y = (v: number) => PAD + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD * 2);
  const path = (pts: { paise: number }[], from: number) => pts.map((p, i) => `${i ? "L" : "M"}${x(from + i).toFixed(1)},${y(p.paise).toFixed(1)}`).join(" ");
  const solid = path(actual, 0);
  /* The forecast starts where the actual line ends. */
  const join = actual.length ? [actual[actual.length - 1]!, ...forecast] : forecast;
  const dashed = path(join, Math.max(0, actual.length - 1));
  const area = actual.length ? `${solid} L${x(actual.length - 1).toFixed(1)},${H} L${x(0).toFixed(1)},${H} Z` : "";
  const dips = forecast.some((p) => p.paise < 0);
  const ticks = [0, Math.floor(n / 2), n].map((i) => all[i]!).filter(Boolean);
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).toUpperCase();
  return (
    <figure className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full sm:h-44" role="img" aria-label={label} preserveAspectRatio="none">
        <defs>
          <linearGradient id="cash-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#22a06b" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#22a06b" stopOpacity="0" />
          </linearGradient>
        </defs>
        {dips && <line x1={PAD} x2={W - PAD} y1={y(0)} y2={y(0)} stroke="#e5484d" strokeOpacity="0.5" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />}
        {area && <path d={area} fill="url(#cash-fill)" />}
        {solid && <path d={solid} fill="none" stroke="#22a06b" strokeWidth="2.25" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
        {forecast.length > 0 && <path d={dashed} fill="none" stroke={dips ? "#e5484d" : "#22a06b"} strokeWidth="2.25" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
      </svg>
      <figcaption className="mt-2 flex justify-between text-[0.6875rem] font-semibold tracking-wide text-faint tabular-nums">
        {ticks.map((t, i) => (
          <span key={i}>{fmt(t.day)}</span>
        ))}
      </figcaption>
      <p className="mt-1 flex gap-4 text-[0.75rem] text-ash">
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[#22a06b]" /> Actual</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-[#22a06b]" /> Forecast</span>
      </p>
    </figure>
  );
}
