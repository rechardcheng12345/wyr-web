import { Prisma } from "@prisma/client";
import { costingStartedAt } from "./costing.js";
import { prisma } from "./db.js";
import { forFees, loadRateBook, orderDay } from "./fee-rates.js";
import { commissionOverrides, orderMoney } from "./fees.js";
import { getSetting } from "./settings.js";
import { WEBSITE_SOLD_STATUSES } from "./sold.js";

// Profit & Loss and Sales Performance: every sale across the website, Shopee, Lazada, TikTok and B2B for
// a period, with its revenue, cost and fees. The single place that decides what counts:
// - Website: paid (paid, sent to BigSeller, shipped, completed) orders by paid date. Product sales are the
//   subtotal less the voucher; the shipping fee is shown on its own line. Gateway fee from Settings.
// - Marketplace: orders by order date, money from fees.js (returned/cancelled: zero sales and cost, real
//   fees stay).
// - B2B: issued invoices not made for a website order, by invoice date. Their cost of goods is taken when
//   the delivery order takes the stock, so it's dated by the costing ledger (voiding puts it back).
// - Cost of goods: the costing ledger (costing.js). Sales before costing started have none ("not costed").
//   Each sale's cost is rounded to the cent first, so totals equal the sum of the per-order figures.
// - Stock adjustments: the value of cost sheet corrections made in the period (a loss or a gain).
// - Expenses: what was entered on the Expenses page.

export const CHANNELS = ["website", "shopee", "lazada", "tiktok", "b2b"];
const MYT_MS = 8 * 3_600_000;
const round2 = (n) => Math.round(n * 100) / 100;
const num = (d) => (d == null ? null : Number(d));

export const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
/** A Malaysia-time day range as instants: [start, end). */
export const myRange = (from, to) => ({ start: new Date(Date.parse(`${from}T00:00:00Z`) - MYT_MS), end: new Date(Date.parse(`${to}T00:00:00Z`) - MYT_MS + 86_400_000) });
export const myDay = (date) => new Date(date.getTime() + MYT_MS).toISOString().slice(0, 10);

const variantName = (v) => (v ? `${v.product.name}${v.variationName ? ` — ${v.variationName}` : ""}` : null);
const VARIANT = { select: { sku: true, variationName: true, product: { select: { name: true, productType: true } } } };

/** Cost of goods per sale and per variant from the ledger: Map sourceId -> { value, missing, byVariant: Map }. */
async function ledgerBy(source, ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    const rows = await prisma.$queryRaw`
      SELECT source_id AS sourceId, variant_id AS variantId, SUM(-qty * unit_cost) AS value, SUM(CASE WHEN unit_cost IS NULL THEN qty ELSE 0 END) AS missing
      FROM cost_movements WHERE source = ${source} AND source_id IN (${Prisma.join(chunk)}) GROUP BY source_id, variant_id`;
    for (const r of rows) {
      const id = Number(r.sourceId);
      const e = out.get(id) ?? { value: 0, missing: false, byVariant: new Map() };
      e.value = round2(e.value + (num(r.value) ?? 0));
      if (Number(r.missing) !== 0) e.missing = true;
      e.byVariant.set(Number(r.variantId), (e.byVariant.get(Number(r.variantId)) ?? 0) + (num(r.value) ?? 0));
      out.set(id, e);
    }
  }
  return out;
}

/** Every sale in [start, end), plus the B2B cost of goods and stock adjustments dated in it. */
export async function collectSales(start, end, { fromDay, toDay } = {}) {
  const startedAt = await costingStartedAt();
  const sales = [];

  // Website
  const web = await prisma.order.findMany({
    where: { status: { in: WEBSITE_SOLD_STATUSES }, paidAt: { gte: start, lt: end } },
    select: { id: true, orderNo: true, paidAt: true, subtotal: true, discount: true, shippingFee: true, total: true, items: { select: { variantId: true, qty: true, unitPrice: true, variant: VARIANT } } },
  });
  const webCost = await ledgerBy(
    "website",
    web.map((o) => o.id),
  );
  const gatewayPct = getSetting("gateway_fee_pct");
  const gatewayFixed = getSetting("gateway_fee_per_order");
  for (const o of web) {
    const costed = Boolean(startedAt) && o.paidAt >= startedAt;
    const L = webCost.get(o.id);
    sales.push({
      channel: "website",
      ref: o.orderNo,
      date: myDay(o.paidAt),
      revenue: round2((num(o.subtotal) ?? 0) - (num(o.discount) ?? 0)),
      shipping: num(o.shippingFee) ?? 0,
      fees: round2(((num(o.total) ?? 0) * gatewayPct) / 100 + gatewayFixed),
      feesEstimated: false,
      cost: costed ? (L?.value ?? 0) : null,
      costMissing: costed && Boolean(L?.missing),
      reversed: false,
      items: o.items
        .filter((i) => i.qty)
        .map((i) => ({ key: i.variantId != null ? `v${i.variantId}` : "deleted", variantId: i.variantId, name: variantName(i.variant) ?? "(deleted product)", sku: i.variant?.sku ?? null, qty: i.qty, revenue: (num(i.unitPrice) ?? 0) * i.qty })),
      itemCost: costed ? (L?.byVariant ?? new Map()) : null,
    });
  }

  // Marketplaces
  const range = { gte: start, lt: end };
  const mkt = await prisma.marketplaceOrder.findMany({
    where: { status: { not: "unpaid" }, OR: [{ orderedAt: range }, { orderedAt: null, createdAt: range }] },
    include: { items: { include: { variant: VARIANT } } },
  });
  const mktCost = await ledgerBy(
    "marketplace",
    mkt.map((o) => o.id),
  );
  const overrides = await commissionOverrides();
  const book = await loadRateBook();
  const ratesFor = (o) => forFees(book.on(o.platform, orderDay(o)));
  for (const o of mkt) {
    const L = mktCost.get(o.id);
    const m = orderMoney(o, { costs: new Map(L ? [[o.id, L]] : []), overrides, startedAt, ratesFor });
    const sold = m.revenue > 0 || !m.reversed;
    sales.push({
      channel: o.platform,
      ref: o.orderNo,
      date: myDay(o.orderedAt ?? o.createdAt),
      revenue: m.revenue,
      shipping: 0,
      fees: m.fees.total,
      // Rate estimates, and pushed fees the push called estimates (not final yet).
      feesEstimated: m.fees.source === "estimate" || m.fees.provisional,
      cost: m.cost,
      costMissing: m.costNote === "no cost" || m.costNote === "unknown SKU",
      unknownSku: m.unmatched.length > 0,
      reversed: m.reversed,
      items: !sold
        ? []
        : o.items.map((i) => ({
            key: i.variantId != null ? `v${i.variantId}` : `${i.noStock ? "service" : "unknown"}:${o.platform}:${i.sku}`,
            variantId: i.variantId,
            name: variantName(i.variant) ?? (i.noStock ? `${i.name ?? i.sku} (no stock)` : `${i.name ?? i.sku} (unknown SKU)`),
            sku: i.variant?.sku ?? i.sku,
            qty: i.qty * Math.max(1, i.packQty),
            revenue: (num(i.unitPrice) ?? 0) * i.qty,
          })),
      itemCost: m.cost == null ? null : (L?.byVariant ?? new Map()),
    });
  }

  // B2B invoices (by invoice date, a calendar date)
  const dayRange = fromDay && toDay ? { gte: new Date(`${fromDay}T00:00:00Z`), lte: new Date(`${toDay}T00:00:00Z`) } : { gte: new Date(start.getTime() + MYT_MS), lt: new Date(end.getTime() + MYT_MS) };
  const invoices = await prisma.document.findMany({
    where: { type: "invoice", status: "issued", orderId: null, docDate: dayRange },
    select: { id: true, docNo: true, docDate: true, total: true, paidAt: true, lines: { select: { variantId: true, qty: true, unitPrice: true, variant: VARIANT } } },
  });
  for (const d of invoices) {
    sales.push({
      channel: "b2b",
      ref: d.docNo,
      date: d.docDate.toISOString().slice(0, 10),
      revenue: num(d.total) ?? 0,
      shipping: 0,
      fees: 0,
      feesEstimated: false,
      cost: null, // from the delivery orders, below
      costMissing: false,
      reversed: false,
      unpaid: !d.paidAt,
      items: d.lines
        .filter((l) => l.variantId != null)
        .map((l) => ({ key: `v${l.variantId}`, variantId: l.variantId, name: variantName(l.variant), sku: l.variant?.sku ?? null, qty: l.qty, revenue: (num(l.unitPrice) ?? 0) * l.qty })),
      itemCost: null,
    });
  }

  // B2B cost of goods and stock adjustments, dated by the ledger.
  const ledgerRows = await prisma.$queryRaw`
    SELECT source, variant_id AS variantId, SUM(-qty * unit_cost) AS value, SUM(CASE WHEN unit_cost IS NULL THEN qty ELSE 0 END) AS missing
    FROM cost_movements WHERE source IN ('b2b', 'adjustment') AND created_at >= ${start} AND created_at < ${end}
    GROUP BY source, variant_id`;
  const b2bCost = { value: 0, missing: false, byVariant: new Map() };
  let adjustments = 0;
  for (const r of ledgerRows) {
    const v = num(r.value) ?? 0;
    if (r.source === "b2b") {
      b2bCost.value += v;
      b2bCost.byVariant.set(Number(r.variantId), (b2bCost.byVariant.get(Number(r.variantId)) ?? 0) + v);
      if (Number(r.missing) !== 0) b2bCost.missing = true;
    } else adjustments -= v; // value is cost taken out; an adjustment's gain is pieces (value) put in
  }
  b2bCost.value = round2(b2bCost.value);

  return { startedAt, sales, b2bCost, adjustments: round2(adjustments) };
}

function emptyChannel(channel) {
  return { channel, orders: 0, revenue: 0, shipping: 0, cost: 0, fees: 0, feesEstimated: 0, notCosted: 0, profit: 0, margin: null };
}

/** The Profit & Loss for a Malaysia-time date range (YYYY-MM-DD, inclusive). */
export async function buildPnl(from, to) {
  const { start, end } = myRange(from, to);
  const { startedAt, sales, b2bCost, adjustments } = await collectSales(start, end, { fromDay: from, toDay: to });

  const channels = Object.fromEntries(CHANNELS.map((c) => [c, emptyChannel(c)]));
  const products = new Map();
  const warnings = { notCosted: 0, noCost: 0, unknownSku: 0, feesEstimated: 0, unpaidInvoices: 0, unpaidInvoiceCount: 0 };
  const product = (item) => {
    const p = products.get(item.key) ?? { key: item.key, variantId: item.variantId, name: item.name, sku: item.sku, qty: 0, revenue: 0, cost: 0, costKnown: true };
    products.set(item.key, p);
    return p;
  };

  for (const s of sales) {
    const c = channels[s.channel];
    if (s.revenue > 0) c.orders++;
    c.revenue += s.revenue + s.shipping;
    c.shipping += s.shipping;
    c.fees += s.fees;
    if (s.feesEstimated) {
      c.feesEstimated += s.fees;
      warnings.feesEstimated += s.fees;
    }
    if (s.channel !== "b2b") {
      if (s.cost == null) {
        if (s.revenue > 0) {
          c.notCosted++;
          warnings.notCosted++;
        }
      } else c.cost += s.cost;
      if (s.costMissing) warnings.noCost++;
      if (s.unknownSku) warnings.unknownSku++;
    } else if (s.unpaid) {
      warnings.unpaidInvoices += s.revenue;
      warnings.unpaidInvoiceCount++;
    }
    for (const i of s.items) {
      const p = product(i);
      p.qty += i.qty;
      p.revenue += i.revenue;
      if (s.channel === "b2b") continue; // cost comes from the delivery orders below
      if (s.itemCost == null) p.costKnown = false;
      else if (i.variantId != null) p.cost += s.itemCost.get(i.variantId) ?? 0;
    }
  }
  channels.b2b.cost = b2bCost.value;
  for (const [variantId, value] of b2bCost.byVariant) {
    const p = products.get(`v${variantId}`) ?? product({ key: `v${variantId}`, variantId, name: null, sku: null });
    p.cost += value;
  }
  // Names for products that only had B2B cost in the period (delivered, invoiced in another period).
  const unnamed = [...products.values()].filter((p) => p.name == null && p.variantId != null);
  if (unnamed.length) {
    const vs = await prisma.productVariant.findMany({ where: { id: { in: unnamed.map((p) => p.variantId) } }, select: { id: true, ...VARIANT.select } });
    const byId = new Map(vs.map((v) => [v.id, v]));
    for (const p of unnamed) {
      p.name = variantName(byId.get(p.variantId)) ?? "(deleted product)";
      p.sku = byId.get(p.variantId)?.sku ?? null;
    }
  }

  for (const c of Object.values(channels)) {
    for (const k of ["revenue", "shipping", "cost", "fees", "feesEstimated"]) c[k] = round2(c[k]);
    c.profit = round2(c.revenue - c.cost - c.fees);
    c.margin = c.revenue > 0 ? round2((c.profit / c.revenue) * 100) : null;
  }

  const expenseRows = await prisma.expense.groupBy({
    by: ["category"],
    where: { date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } },
    _sum: { amount: true },
    _count: { _all: true },
  });
  const expenses = expenseRows.map((e) => ({ category: e.category, amount: round2(num(e._sum.amount) ?? 0), entries: e._count._all })).sort((a, b) => b.amount - a.amount);
  const expensesTotal = round2(expenses.reduce((s, e) => s + e.amount, 0));

  const sum = (k, list = Object.values(channels)) => round2(list.reduce((s, c) => s + c[k], 0));
  const marketplaces = ["shopee", "lazada", "tiktok"].map((c) => channels[c]);
  const revenue = sum("revenue");
  const cogs = sum("cost");
  const grossProfit = round2(revenue - cogs);
  const platformFees = sum("fees", marketplaces);
  const gatewayFees = channels.website.fees;
  const netProfit = round2(grossProfit - platformFees - gatewayFees + adjustments - expensesTotal);

  return {
    from,
    to,
    costingStartedAt: startedAt,
    // Costing must have started by the first day for every sale in the period to carry a cost.
    fullyCosted: Boolean(startedAt) && startedAt <= start,
    statement: {
      sales: {
        website: round2(channels.website.revenue - channels.website.shipping),
        shopee: channels.shopee.revenue,
        lazada: channels.lazada.revenue,
        tiktok: channels.tiktok.revenue,
        b2b: channels.b2b.revenue,
      },
      shipping: channels.website.shipping,
      revenue,
      cogs,
      grossProfit,
      grossMargin: revenue > 0 ? round2((grossProfit / revenue) * 100) : null,
      platformFees,
      platformFeesEstimated: sum("feesEstimated", marketplaces),
      gatewayFees,
      adjustments,
      expenses,
      expensesTotal,
      netProfit,
      netMargin: revenue > 0 ? round2((netProfit / revenue) * 100) : null,
    },
    channels: CHANNELS.map((c) => channels[c]),
    products: [...products.values()]
      .map((p) => {
        const revenueP = round2(p.revenue);
        const cost = p.costKnown ? round2(p.cost) : null;
        return {
          key: p.key,
          variantId: p.variantId,
          name: p.name,
          sku: p.sku,
          qty: p.qty,
          revenue: revenueP,
          cost,
          profit: cost == null ? null : round2(revenueP - cost),
          margin: cost == null || revenueP <= 0 ? null : round2(((revenueP - cost) / revenueP) * 100),
        };
      })
      .sort((a, b) => b.revenue - a.revenue),
    warnings: { ...warnings, feesEstimated: round2(warnings.feesEstimated), unpaidInvoices: round2(warnings.unpaidInvoices) },
  };
}

/** Sales Performance across channels: totals, daily revenue per channel and the top products. */
export async function buildSales(from, to) {
  const { start, end } = myRange(from, to);
  const { sales } = await collectSales(start, end, { fromDay: from, toDay: to });
  const days = new Map();
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) days.set(new Date(t).toISOString().slice(0, 10), Object.fromEntries(CHANNELS.map((c) => [c, 0])));
  const totals = Object.fromEntries(CHANNELS.map((c) => [c, { revenue: 0, orders: 0 }]));
  const products = new Map();
  for (const s of sales) {
    const value = s.revenue + s.shipping;
    if (value <= 0) continue;
    totals[s.channel].revenue += value;
    totals[s.channel].orders++;
    const day = days.get(s.date);
    if (day) day[s.channel] += value;
    for (const i of s.items) {
      const p = products.get(i.key) ?? { product: i.name, qty: 0, revenue: 0 };
      p.qty += i.qty;
      p.revenue += i.revenue;
      products.set(i.key, p);
    }
  }
  const revenue = round2(Object.values(totals).reduce((s, t) => s + t.revenue, 0));
  const orders = Object.values(totals).reduce((s, t) => s + t.orders, 0);
  return {
    revenue,
    orders,
    avgOrderValue: orders ? round2(revenue / orders) : 0,
    channels: CHANNELS.map((c) => ({ channel: c, revenue: round2(totals[c].revenue), orders: totals[c].orders })),
    revenueByDay: [...days].map(([date, v]) => ({ date, ...Object.fromEntries(CHANNELS.map((c) => [c, round2(v[c])])), revenue: round2(CHANNELS.reduce((s, c) => s + v[c], 0)) })),
    topProducts: [...products.values()]
      .map((p) => ({ ...p, revenue: round2(p.revenue) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8),
  };
}
