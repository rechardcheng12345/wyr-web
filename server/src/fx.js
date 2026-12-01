import { prisma } from "./db.js";

// Exchange rates for purchase entry: MYR per 1 unit of a currency (e.g. CNY/RMB for 1688 purchases), to
// prefill the rate field. The rate the purchaser saves is what counts; this only suggests it.
// Sources, both free and without a key:
//   1. Frankfurter (api.frankfurter.app): European Central Bank reference rates, published on working
//      days. Takes a date, so a purchase paid last week gets that day's rate (on a weekend or holiday,
//      the last working day before it).
//   2. open.er-api.com (ExchangeRate-API's open endpoint): latest rate only, used when (1) fails for today.
// Each rate is cached per currency and day in the settings table (key _fx_<CUR>_<YYYY-MM-DD>), so a day's
// rate is fetched once. If every source fails, the last cached rate for the currency is offered, marked
// stale, else the rate of the last purchase in that currency, else nothing (enter it by hand).

const TIMEOUT_MS = 6000;
const KEY_PREFIX = "_fx_";

export const todayMY = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const valid = (n) => typeof n === "number" && Number.isFinite(n) && n > 0 && n < 10_000;

/** Live sources, in order. Each returns { rate, rateDate, source } or throws. Replaceable for tests. */
let sources = [
  async (currency, date) => {
    const path = date === todayMY() ? "latest" : date;
    const j = await getJson(`https://api.frankfurter.app/${path}?from=${currency}&to=MYR`);
    if (!valid(j?.rates?.MYR)) throw new Error("no MYR rate");
    return { rate: j.rates.MYR, rateDate: j.date ?? date, source: "European Central Bank (frankfurter.app)" };
  },
  async (currency, date) => {
    if (date !== todayMY()) throw new Error("latest only");
    const j = await getJson(`https://open.er-api.com/v6/latest/${currency}`);
    if (j?.result !== "success" || !valid(j?.rates?.MYR)) throw new Error("no MYR rate");
    return { rate: j.rates.MYR, rateDate: date, source: "ExchangeRate-API (open.er-api.com)" };
  },
];

/** For tests: replace the live sources with fakes. */
export function setFxSources(list) {
  sources = list;
}

const round6 = (n) => Math.round(n * 1e6) / 1e6;

/**
 * { currency, date, rate, rateDate, source, status } for MYR per 1 unit of currency on a day.
 * status: "live" (fetched now), "cached" (fetched earlier for this day), "stale" (an older day's rate,
 * because no source answered), "last_purchase" (the rate saved on the last purchase in this currency),
 * "none" (enter it by hand). MYR is always 1.
 */
export async function rateFor(currency, date = todayMY()) {
  if (currency === "MYR") return { currency, date, rate: 1, rateDate: date, source: null, status: "live" };
  const key = `${KEY_PREFIX}${currency}_${date}`;
  const cached = await prisma.setting.findUnique({ where: { key } });
  if (cached) {
    try {
      return { ...JSON.parse(cached.value), currency, date, status: "cached" };
    } catch {
      // a broken cache row: fetch again
    }
  }
  const errors = [];
  for (const source of sources) {
    try {
      const got = await source(currency, date);
      const entry = { rate: round6(got.rate), rateDate: got.rateDate, source: got.source };
      await prisma.setting.upsert({ where: { key }, create: { key, value: JSON.stringify(entry) }, update: { value: JSON.stringify(entry) } });
      return { ...entry, currency, date, status: "live" };
    } catch (err) {
      errors.push(err.message);
    }
  }
  console.warn(`[fx] no ${currency} rate for ${date}: ${errors.join("; ")}`);
  const last = await prisma.setting.findFirst({ where: { key: { startsWith: `${KEY_PREFIX}${currency}_` } }, orderBy: { key: "desc" } });
  if (last) {
    try {
      return { ...JSON.parse(last.value), currency, date, status: "stale" };
    } catch {
      // fall through
    }
  }
  const po = await prisma.purchaseOrder.findFirst({ where: { currency }, orderBy: [{ orderDate: "desc" }, { id: "desc" }], select: { exchangeRate: true, orderDate: true } });
  if (po) return { currency, date, rate: Number(po.exchangeRate), rateDate: po.orderDate.toISOString().slice(0, 10), source: "your last purchase in this currency", status: "last_purchase" };
  return { currency, date, rate: null, rateDate: null, source: null, status: "none" };
}
