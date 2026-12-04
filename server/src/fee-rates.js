import { prisma } from "./db.js";
import { MARKETPLACE_SOLD_STATUSES } from "./sold.js";
import { getSetting, saveSettings } from "./settings.js";

// Dated default fee rates per platform, for ESTIMATED fees (orders without real fees from a push or an
// income report). Each change is a new FeeRateVersion row from a date on; an order is estimated with the
// version in effect on its order date (Malaysia time), so a change re-estimates only orders on or after
// its date and leaves earlier estimates alone. Real fees are never touched: estimates are worked out
// when read (src/fees.js), and only orders with no real fees use them.
// - The first change for a platform also saves a "baseline" version (from 2000-01-01) with the rates in
//   use until then, so older orders keep them.
// - Settings (fee_<platform>_*) mirror the version in effect today: a change through the API that takes
//   effect today or earlier updates them, and a change on the Settings page adds a version from today.
// - With no version at all, the Settings values apply (as before versions existed).

export const PLATFORMS = ["shopee", "lazada", "tiktok"];
// API field -> settings key suffix and limit. Percentages of the item total; perOrder is RM per order.
export const RATE_FIELDS = {
  commissionPct: { setting: "commission_pct", max: 100 },
  transactionPct: { setting: "transaction_pct", max: 100 },
  servicePct: { setting: "service_pct", max: 100 },
  promotionPct: { setting: "promotion_pct", max: 100 },
  perOrder: { setting: "per_order", max: 10_000 },
};
const BASELINE_DATE = "2000-01-01";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class RateError extends Error {}

export const todayMY = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
/** The Malaysia-time day an order counts on (order date, else when it was first saved). */
export const orderDay = (order) => new Date((order.orderedAt ?? order.createdAt).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
const iso = (d) => d.toISOString().slice(0, 10);
const round2 = (n) => Math.round(n * 100) / 100;

/** The Settings values for a platform, as API fields. */
export function settingsRates(platform) {
  return Object.fromEntries(Object.entries(RATE_FIELDS).map(([field, f]) => [field, getSetting(`fee_${platform}_${f.setting}`)]));
}

const fromRow = (v) => ({
  commissionPct: Number(v.commissionPct),
  transactionPct: Number(v.transactionPct),
  servicePct: Number(v.servicePct),
  promotionPct: Number(v.promotionPct),
  perOrder: Number(v.perOrder),
});

const describe = (v) => ({ id: v.id, platform: v.platform, effectiveFrom: iso(v.effectiveFrom), ...fromRow(v), source: v.source, note: v.note, createdAt: v.createdAt });

/**
 * The rates fees.js uses: { commission, transaction, service, promotion, perOrder } (percent / RM), plus
 * effectiveFrom, the day the version took effect (null for Settings values), which becomes fees.ratesFrom.
 */
export const forFees = (r) => ({
  commission: r.commissionPct,
  transaction: r.transactionPct,
  service: r.servicePct,
  promotion: r.promotionPct,
  perOrder: r.perOrder,
  effectiveFrom: r.effectiveFrom ?? null,
});

/**
 * All versions, with on(platform, day) -> { ...rates, effectiveFrom, source } in effect that day: the
 * latest version dated on or before it (for one date, the last saved), else the Settings values.
 */
export async function loadRateBook(db = prisma, extra = []) {
  const rows = [...(await db.feeRateVersion.findMany({ orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] })), ...extra];
  const byPlatform = new Map(PLATFORMS.map((p) => [p, []]));
  for (const r of rows) byPlatform.get(r.platform)?.push(r);
  for (const list of byPlatform.values()) list.sort((a, b) => iso(a.effectiveFrom).localeCompare(iso(b.effectiveFrom)) || (a.id ?? Infinity) - (b.id ?? Infinity));
  return {
    versions: byPlatform,
    on(platform, day) {
      let hit = null;
      for (const v of byPlatform.get(platform) ?? []) if (iso(v.effectiveFrom) <= day) hit = v;
      return hit ? { ...fromRow(hit), effectiveFrom: iso(hit.effectiveFrom), source: hit.source } : { ...settingsRates(platform), effectiveFrom: null, source: "settings" };
    },
  };
}

function parseChange(raw) {
  if (!raw || typeof raw !== "object") throw new RateError("Each change must be an object");
  const platform = String(raw.platform ?? "").trim().toLowerCase().replace(/\s+shop$/, "");
  if (!PLATFORMS.includes(platform)) throw new RateError("platform must be shopee, lazada or tiktok");
  const effectiveFrom = raw.effectiveFrom == null || raw.effectiveFrom === "" ? todayMY() : String(raw.effectiveFrom);
  if (!DATE_RE.test(effectiveFrom) || Number.isNaN(Date.parse(effectiveFrom)) || effectiveFrom < BASELINE_DATE) throw new RateError("effectiveFrom must be a date, YYYY-MM-DD");
  const allowed = new Set([...Object.keys(RATE_FIELDS), "platform", "effectiveFrom", "note", "rates"]);
  const source = raw.rates && typeof raw.rates === "object" ? raw.rates : raw;
  const unknown = Object.keys(raw).filter((k) => !allowed.has(k)).concat(source === raw ? [] : Object.keys(source).filter((k) => !RATE_FIELDS[k]));
  if (unknown.length) throw new RateError(`Unknown field: ${unknown.join(", ")}. Rates are ${Object.keys(RATE_FIELDS).join(", ")}`);
  const rates = {};
  for (const [field, f] of Object.entries(RATE_FIELDS)) {
    if (!(field in source)) continue;
    const n = typeof source[field] === "string" ? Number(source[field]) : source[field];
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > f.max) throw new RateError(`${field} must be a number from 0 to ${f.max}`);
    rates[field] = round2(n);
  }
  if (!Object.keys(rates).length) throw new RateError(`Send at least one rate: ${Object.keys(RATE_FIELDS).join(", ")}`);
  const note = raw.note == null ? null : String(raw.note).trim().slice(0, 255) || null;
  return { platform, effectiveFrom, rates, note };
}

const sameRates = (a, b) => Object.keys(RATE_FIELDS).every((k) => a[k] === b[k]);

/** Estimated-fee orders a version from `from` up to (not including) `until` re-estimates. */
async function ordersInWindow(db, platform, from, until) {
  const start = new Date(Date.parse(`${from}T00:00:00+08:00`));
  const range = { gte: start, ...(until && { lt: new Date(Date.parse(`${until}T00:00:00+08:00`)) }) };
  return db.marketplaceOrder.findMany({
    where: { platform, status: { in: MARKETPLACE_SOLD_STATUSES }, OR: [{ orderedAt: range }, { orderedAt: null, createdAt: range }] },
    include: { items: true },
  });
}

/**
 * Applies rate changes ([{ platform, effectiveFrom?, rates | fields, note? }]), or only reports them
 * (dryRun). Each result: what changed, the version saved, and the orders it re-estimates (those with no
 * real fees, dated from effectiveFrom up to the next version) with their estimated fees before and after.
 * baseline: the rates in use before this change (for a Settings page change, read before saving).
 */
export async function changeRates(list, { dryRun = false, source = "api", baseline = null } = {}) {
  const { orderFees, commissionOverrides } = await import("./fees.js");
  const changes = list.map(parseChange);
  const overrides = await commissionOverrides();
  const results = [];
  const mirror = [];
  for (const c of changes) {
    await prisma.$transaction(async (tx) => {
      // One change at a time per platform: the row lock serialises concurrent PUTs.
      await tx.$queryRaw`SELECT id FROM fee_rate_versions WHERE platform = ${c.platform} ORDER BY id DESC LIMIT 1 FOR UPDATE`;
      const before = await loadRateBook(tx);
      const pending = [];
      if (!before.versions.get(c.platform).length) {
        pending.push({ platform: c.platform, effectiveFrom: new Date(`${BASELINE_DATE}T00:00:00Z`), ...(baseline?.[c.platform] ?? settingsRates(c.platform)), source: "baseline", note: "Rates in use before the first change" });
      }
      const withBaseline = await loadRateBook(tx, pending);
      const was = withBaseline.on(c.platform, c.effectiveFrom);
      const full = { ...Object.fromEntries(Object.keys(RATE_FIELDS).map((k) => [k, was[k]])), ...c.rates };
      if (sameRates(was, full)) {
        results.push({ platform: c.platform, effectiveFrom: c.effectiveFrom, result: "unchanged", rates: full, reEstimated: 0 });
        return;
      }
      const row = { platform: c.platform, effectiveFrom: new Date(`${c.effectiveFrom}T00:00:00Z`), ...full, source, note: c.note };
      const after = await loadRateBook(tx, [...pending, row]);
      const next = withBaseline.versions.get(c.platform).find((v) => iso(v.effectiveFrom) > c.effectiveFrom);
      const until = next ? iso(next.effectiveFrom) : null;
      const orders = await ordersInWindow(tx, c.platform, c.effectiveFrom, until);
      const rateFn = (book) => (o) => forFees(book.on(o.platform, orderDay(o)));
      const estimated = orders.filter((o) => !o.feesSource);
      const feesBefore = round2(estimated.reduce((s, o) => s + orderFees(o, overrides, rateFn(withBaseline)).total, 0));
      const feesAfter = round2(estimated.reduce((s, o) => s + orderFees(o, overrides, rateFn(after)).total, 0));
      let saved = null;
      if (!dryRun) {
        for (const p of pending) await tx.feeRateVersion.create({ data: p });
        saved = await tx.feeRateVersion.create({ data: row });
        if (source !== "settings" && c.effectiveFrom <= todayMY() && (!next || iso(next.effectiveFrom) > todayMY())) mirror.push({ platform: c.platform, rates: full });
      }
      results.push({
        platform: c.platform,
        effectiveFrom: c.effectiveFrom,
        until,
        result: dryRun ? "would_change" : "changed",
        changed: Object.fromEntries(Object.keys(RATE_FIELDS).filter((k) => was[k] !== full[k]).map((k) => [k, { from: was[k], to: full[k] }])),
        rates: full,
        version: saved ? describe(saved) : null,
        reEstimated: estimated.length,
        estimatedFees: { before: feesBefore, after: feesAfter },
        // Orders in the same dates whose fees are real (pushed or from a report): never changed by rates.
        untouchedRealFees: orders.length - estimated.length,
      });
    });
  }
  // Settings show the rates in effect today (outside the transaction: saveSettings has its own).
  for (const m of mirror) {
    const values = Object.fromEntries(Object.entries(RATE_FIELDS).map(([field, f]) => [`fee_${m.platform}_${f.setting}`, m.rates[field]]));
    const saved = await saveSettings(values);
    if (saved.errors) console.error("[fee-rates] couldn't mirror rates into settings:", JSON.stringify(saved.errors));
  }
  return results;
}

/** Settings page saved: a version from today for each platform whose fee settings changed. */
export async function versionSettingsChange(before) {
  const changes = PLATFORMS.filter((p) => !sameRates(before[p], settingsRates(p))).map((p) => ({ platform: p, effectiveFrom: todayMY(), rates: settingsRates(p), note: "Changed on the Settings page" }));
  if (!changes.length) return [];
  return changeRates(changes, { source: "settings", baseline: before });
}

export const snapshotSettingsRates = () => Object.fromEntries(PLATFORMS.map((p) => [p, settingsRates(p)]));

/** Per platform: the rates in effect today, changes scheduled for later, and the latest change; for GET /status and GET /fee-rates. */
export async function rateOverview({ historyLimit = 0 } = {}) {
  const book = await loadRateBook();
  const today = todayMY();
  const platforms = PLATFORMS.map((platform) => {
    const list = book.versions.get(platform);
    const latest = [...list].sort((a, b) => b.id - a.id)[0];
    return {
      platform,
      current: book.on(platform, today),
      upcoming: list.filter((v) => iso(v.effectiveFrom) > today).map(describe),
      lastChange: latest ? describe(latest) : null,
      ...(historyLimit && { history: [...list].sort((a, b) => b.id - a.id).slice(0, historyLimit).map(describe) }),
    };
  });
  const last = platforms.map((p) => p.lastChange).filter(Boolean).sort((a, b) => b.id - a.id)[0];
  return { platforms, lastChangedAt: last?.createdAt ?? null };
}
