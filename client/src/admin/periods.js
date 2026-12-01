// Report periods in Malaysia calendar days (YYYY-MM-DD), for the Profit & Loss and Expenses pages.

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const parse = (s) => s.split("-").map(Number);

export function todayISO() {
  return new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/** The month, quarter or year containing a day. */
export function periodOf(kind, day = todayISO()) {
  const [y, m] = parse(day);
  if (kind === "year") return { kind, from: iso(y, 1, 1), to: iso(y, 12, 31) };
  if (kind === "quarter") {
    const q = Math.floor((m - 1) / 3);
    return { kind, from: iso(y, q * 3 + 1, 1), to: iso(y, q * 3 + 3, lastDay(y, q * 3 + 3)) };
  }
  return { kind: "month", from: iso(y, m, 1), to: iso(y, m, lastDay(y, m)) };
}

const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The period just before (step -1) or after (step 1): the same kind, or the same length for a custom range. */
export function shift(period, step) {
  if (period.kind === "custom") {
    const days = Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86_400_000) + 1;
    return { kind: "custom", from: addDays(period.from, step * days), to: addDays(period.to, step * days) };
  }
  return periodOf(period.kind, step < 0 ? addDays(period.from, -1) : addDays(period.to, 1));
}

export function periodLabel(p) {
  const [y, m] = parse(p.from);
  if (p.kind === "year") return String(y);
  if (p.kind === "quarter") return `Q${Math.floor((m - 1) / 3) + 1} ${y}`;
  if (p.kind === "month") return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-MY", { month: "long", year: "numeric", timeZone: "UTC" });
  const fmt = (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return `${fmt(p.from)} – ${fmt(p.to)}`;
}
