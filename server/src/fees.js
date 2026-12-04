import { Prisma } from "@prisma/client";
import { prisma } from "./db.js";
import { getSetting } from "./settings.js";
import { MARKETPLACE_SOLD_STATUSES } from "./sold.js";

// Marketplace fees and profit per order: the single place that decides them.
// - Real fees: what the order push (or, later, the income report upload) saved on the order
//   (fees_source set). They count even on a cancelled or returned order, since platforms may still charge.
// - Estimated fees, until then: each item's selling price × its commission rate (the product's own rate
//   from the fee rates sheet, else the platform rate), plus transaction, service and promotion
//   percentages of the item total and a fixed fee per order. The platform rates are the ones in effect on
//   the order's date (src/fee-rates.js), else Settings. Charges pushed on their own ("charges": a
//   shop-funded voucher, a promotion charge) are added to the estimate.
// - Cost: what the costing ledger took out for the order (src/costing.js), net of anything put back.

export const PLATFORMS = ["shopee", "lazada", "tiktok"];
export const FEE_PARTS = ["commission", "transaction", "service", "promotion", "affiliate", "shipping", "sellerVoucher", "other"];
const COLUMNS = {
  commission: "feeCommission",
  transaction: "feeTransaction",
  service: "feeService",
  promotion: "feePromotion",
  affiliate: "feeAffiliate",
  shipping: "feeShipping",
  sellerVoucher: "sellerVoucher",
  other: "feeOther",
};

const round2 = (n) => Math.round(n * 100) / 100;
const num = (d) => (d == null ? null : Number(d));

export function defaultRates(platform) {
  return {
    commission: getSetting(`fee_${platform}_commission_pct`),
    transaction: getSetting(`fee_${platform}_transaction_pct`),
    service: getSetting(`fee_${platform}_service_pct`),
    promotion: getSetting(`fee_${platform}_promotion_pct`),
    perOrder: getSetting(`fee_${platform}_per_order`),
  };
}

/** Products' own commission rates: Map "variantId|platform" -> percent. */
export async function commissionOverrides(db = prisma) {
  const rows = await db.variantFeeRate.findMany({ select: { variantId: true, platform: true, commissionPct: true } });
  return new Map(rows.map((r) => [`${r.variantId}|${r.platform}`, Number(r.commissionPct)]));
}

/** The order's item total: unit price × qty, or the order total when no item has a price. */
export function itemsValue(order) {
  const priced = order.items.filter((i) => i.unitPrice != null);
  if (!priced.length) return num(order.total) ?? 0;
  return round2(priced.reduce((s, i) => s + num(i.unitPrice) * i.qty, 0));
}

const zeroParts = () => Object.fromEntries(FEE_PARTS.map((k) => [k, 0]));

/**
 * { source: "sync" | "report" | "estimate" | "none", final, provisional, parts, total, ratesMissing }.
 * final: report fees always; pushed fees as the push said (true / false / null = not said).
 * provisional: pushed fees the push itself called estimates (feesFinal false), e.g. Shopee escrow before
 * completion; reports and the P&L count them with the estimates.
 * Unsold orders (unpaid, cancelled, returned) only carry real fees, if any were sent.
 * ratesFor(order) -> { commission, transaction, service, promotion, perOrder, effectiveFrom? }: the
 * platform rates for the order's date (src/fee-rates.js); without it, Settings.
 */
export function orderFees(order, overrides, ratesFor = null) {
  if (order.feesSource) {
    const parts = Object.fromEntries(FEE_PARTS.map((k) => [k, num(order[COLUMNS[k]]) ?? 0]));
    const final = order.feesSource === "report" ? true : (order.feesFinal ?? null);
    return { source: order.feesSource, final, provisional: final === false, parts, total: round2(Object.values(parts).reduce((s, v) => s + v, 0)), ratesMissing: false };
  }
  if (!MARKETPLACE_SOLD_STATUSES.includes(order.status)) return { source: "none", final: null, provisional: false, parts: zeroParts(), total: 0, ratesMissing: false };

  const rates = ratesFor ? ratesFor(order) : defaultRates(order.platform);
  const parts = zeroParts();
  let usedOverride = false;
  for (const i of order.items) {
    if (i.unitPrice == null) continue;
    const own = i.variantId != null ? overrides.get(`${i.variantId}|${order.platform}`) : undefined;
    if (own != null) usedOverride = true;
    parts.commission += num(i.unitPrice) * i.qty * ((own ?? rates.commission) / 100);
  }
  const base = itemsValue(order);
  if (!order.items.some((i) => i.unitPrice != null)) parts.commission = base * (rates.commission / 100);
  parts.transaction = base * (rates.transaction / 100);
  parts.service = base * (rates.service / 100);
  parts.promotion = base * ((rates.promotion ?? 0) / 100);
  parts.other = rates.perOrder;
  // Charges pushed on their own while the fees are estimated: known amounts, added as they are.
  const charges = { sellerVoucher: num(order.sellerVoucher) ?? 0, promotion: num(order.feePromotion) ?? 0 };
  parts.sellerVoucher += charges.sellerVoucher;
  parts.promotion += charges.promotion;
  for (const k of FEE_PARTS) parts[k] = round2(parts[k]);
  // No percentage rate entered (and no product's own rate): the estimate is only the fixed per-order fee
  // (the RM 1 fulfillment default), so the platform's commission and fees are missing.
  const ratesMissing = !usedOverride && rates.commission === 0 && rates.transaction === 0 && rates.service === 0 && !rates.promotion;
  return {
    source: "estimate",
    final: false,
    provisional: false,
    parts,
    total: round2(Object.values(parts).reduce((s, v) => s + v, 0)),
    ratesMissing,
    ratesFrom: rates.effectiveFrom ?? null,
    charges: charges.sellerVoucher || charges.promotion ? charges : null,
  };
}

/** What the costing ledger says each marketplace order cost: Map orderId -> { value, missing }. */
export async function marketplaceCosts(orderIds, db = prisma) {
  if (!orderIds.length) return new Map();
  const out = new Map();
  // In chunks, so IN lists stay a sensible size. missing: pieces still out that left with no cost.
  for (let i = 0; i < orderIds.length; i += 1000) {
    const ids = orderIds.slice(i, i + 1000);
    const rows = await db.$queryRaw`
      SELECT source_id AS sourceId, SUM(-qty * unit_cost) AS value, SUM(CASE WHEN unit_cost IS NULL THEN qty ELSE 0 END) AS missing
      FROM cost_movements WHERE source = 'marketplace' AND source_id IN (${Prisma.join(ids)}) GROUP BY source_id`;
    for (const r of rows) out.set(Number(r.sourceId), { value: round2(num(r.value) ?? 0), missing: Number(r.missing) !== 0 });
  }
  return out;
}

/**
 * Revenue, cost, fees and profit of one marketplace order. ctx: { costs, overrides, startedAt, ratesFor }.
 * Returned or cancelled orders show zero sales and cost (both reversed); only real fees remain.
 */
export function orderMoney(order, { costs, overrides, startedAt, ratesFor = null }) {
  const sold = MARKETPLACE_SOLD_STATUSES.includes(order.status);
  const reversed = order.status === "cancelled" || order.status === "returned";
  const revenue = sold ? itemsValue(order) : 0;
  const fees = orderFees(order, overrides, ratesFor);
  const unmatched = order.items.filter((i) => i.variantId == null && !i.noStock).map((i) => i.sku);
  const placed = order.orderedAt ?? order.createdAt;
  const costed = Boolean(startedAt) && placed >= startedAt;
  const c = costs.get(order.id);
  let cost = null;
  let costNote = null;
  if (!costed) costNote = startedAt ? "before costing started" : "costing not started";
  else {
    cost = sold || reversed ? (c?.value ?? 0) : 0;
    if (sold && (c?.missing || unmatched.length)) costNote = unmatched.length ? "unknown SKU" : "no cost";
  }
  const counts = sold || reversed;
  const profit = !counts ? null : cost == null ? null : round2(revenue - cost - fees.total);
  return {
    revenue,
    cost,
    costNote,
    fees,
    profit,
    // Before fees and after them, as a share of sales.
    margin: profit != null && revenue > 0 ? round2((profit / revenue) * 100) : null,
    marginBeforeFees: cost != null && revenue > 0 ? round2(((revenue - cost) / revenue) * 100) : null,
    unmatched,
    reversed,
  };
}
