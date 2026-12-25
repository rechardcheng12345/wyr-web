import { Prisma } from "@prisma/client";
import express, { Router } from "express";
import { safeEqual } from "../auth.js";
import { costSale } from "../costing.js";
import { prisma } from "../db.js";
import { RateError, changeRates, rateOverview } from "../fee-rates.js";
import { MAX_SYNC_PRODUCTS, productSyncStatus, syncProducts } from "../product-sync.js";
import { createLimiter } from "../rate-limit.js";
import { MARKETPLACE_SOLD_STATUSES, clearSoldCache } from "../sold.js";
import { logStockMovement } from "../stock.js";
import { alertOversold, oversoldRows } from "../sync-health.js";

// Machine-to-machine API for keeping the site in step with BigSeller:
//   POST /api/sync/orders  marketplace orders (new or updated), kept for sales and profit reporting.
//                          They never change stock: BigSeller is the stock master, and website stock
//                          comes only from POST /stock. Each order may also carry what the platform charged and paid out: a "fees"
//                          object (FEE_FIELDS below), "payout" and "payoutAt", for profit reporting.
//                          Leaving them out keeps what was saved before; "fees": null clears the fees.
//                          Once an income report has set an order's fees (fees_source "report"), pushes
//                          leave its fees, payout and payout date alone.
//   POST /api/sync/stock   a stock count: sets each SKU's on-hand qty to the number sent.
//   POST /api/sync/products  BigSeller's SKU list: a SKU the site doesn't have is created as a hidden
//                          product for the owner to set up; known SKUs are never changed (src/product-sync.js).
// All take ?dryRun=1 to see what would change without saving anything. Authenticated with the
// SYNC_API_KEY env var, sent as "Authorization: Bearer <key>" or "X-API-Key: <key>".

export const syncRouter = Router();

export const LAST_SYNC_KEY = "_last_sync_at";
const MIN_KEY_LENGTH = 24;
const MAX_ORDERS = 500;
const MAX_ITEMS_PER_ORDER = 200;
const MAX_STOCK_ITEMS = 5000;
const MAX_QTY = 1_000_000;

const PLATFORMS = { shopee: "shopee", lazada: "lazada", tiktok: "tiktok", tiktokshop: "tiktok", "tiktok shop": "tiktok" };
// Status sent -> saved. Matching ignores case, and spaces and hyphens count as underscores, so Shopee's
// raw statuses (READY_TO_SHIP, TO_CONFIRM_RECEIVE, ...) work as sent. "delivered" is kept apart from
// "completed": the buyer has the parcel but hasn't confirmed, so the platform hasn't settled yet.
const STATUSES = {
  unpaid: "unpaid",
  pending: "unpaid",
  paid: "paid",
  to_ship: "paid",
  ready_to_ship: "paid",
  processing: "paid",
  processed: "paid",
  retry_ship: "paid",
  shipped: "shipped",
  in_transit: "shipped",
  delivered: "delivered",
  to_confirm_receive: "delivered",
  completed: "completed",
  cancelled: "cancelled",
  canceled: "cancelled",
  returned: "returned",
  refunded: "returned",
  to_return: "returned",
};
// Shopee's IN_CANCEL: the buyer asked to cancel and the seller hasn't answered. An order the site already
// holds keeps its saved status until the platform decides (CANCELLED, or back to READY_TO_SHIP); a new one
// is saved as unpaid, so it isn't counted as a sale until then.
const KEEP_STATUS = new Set(["in_cancel"]);

/** The saved status for a status as sent: a STATUSES value, "keep" (IN_CANCEL) or undefined if unknown. */
export function mapStatus(raw) {
  const key = String(raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return KEEP_STATUS.has(key) ? "keep" : STATUSES[key];
}
// Unique key race and write conflict/deadlock.
const RETRY_CODES = new Set(["P2002", "P2034"]);

const failedAuth = createLimiter({ windowMs: 15 * 60_000, max: 20 });

function requireSyncKey(req, res, next) {
  const key = process.env.SYNC_API_KEY?.trim() ?? "";
  if (key.length < MIN_KEY_LENGTH) {
    res.status(503).json({ error: `Sync API is off: set SYNC_API_KEY (at least ${MIN_KEY_LENGTH} characters) on the server` });
    return;
  }
  if (failedAuth.blocked(req.ip)) {
    res.status(429).json({ error: "Too many failed attempts, try again later" });
    return;
  }
  const header = req.get("authorization") ?? "";
  const given = (header.toLowerCase().startsWith("bearer ") ? header.slice(7) : req.get("x-api-key") ?? "").trim();
  if (!given || !safeEqual(given, key)) {
    failedAuth.hit(req.ip);
    res.status(401).json({ error: "Invalid API key" });
    return;
  }
  next();
}

syncRouter.use(requireSyncKey);
syncRouter.use((req, _res, next) => {
  if (req.method === "POST" && !["1", "true", "yes"].includes(String(req.query.dryRun ?? "").toLowerCase())) {
    const value = JSON.stringify(new Date().toISOString());
    prisma.$executeRaw`INSERT INTO settings (\`key\`, value, updated_at) VALUES (${LAST_SYNC_KEY}, ${value}, NOW()) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = NOW()`.catch((err) =>
      console.error("[sync] could not record the sync time:", err.message),
    );
  }
  next();
});
// Daily pushes can be large; the app-wide JSON parser stops at 100 kB.
syncRouter.use(express.json({ limit: "5mb" }));

class InputError extends Error {}

function text(raw, max, label, required = false) {
  const value = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (raw != null && typeof raw !== "string" && typeof raw !== "number") throw new InputError(`${label} must be text`);
  if (required && !value) throw new InputError(`${label} is required`);
  if (value.length > max) throw new InputError(`${label} is longer than ${max} characters`);
  return value || null;
}

function money(raw, label) {
  if (raw == null || raw === "") return null;
  const n = typeof raw === "string" ? Number(raw) : raw;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n >= 1e8) throw new InputError(`${label} must be an amount in RM`);
  return Math.round(n * 100) / 100;
}

/** Like money(), but may be negative: a payout after a return, or a credit among the fees. */
function signedMoney(raw, label) {
  if (raw == null || raw === "") return null;
  const n = typeof raw === "string" ? Number(raw) : raw;
  if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) >= 1e8) throw new InputError(`${label} must be an amount in RM`);
  return Math.round(n * 100) / 100;
}

// Request key in "fees" -> marketplace_orders column. All are charges in RM (>= 0), except "other",
// which is signed: positive = charged to us, negative = credited to us.
const FEE_FIELDS = {
  commission: "feeCommission",
  transaction: "feeTransaction",
  service: "feeService",
  promotion: "feePromotion",
  affiliate: "feeAffiliate",
  shipping: "feeShipping",
  sellerVoucher: "sellerVoucher",
  other: "feeOther",
};
const FEE_COLUMNS = Object.values(FEE_FIELDS);
// "charges": known charges sent while the rest of the fees are still unknown (e.g. Lazada/TikTok via
// BigSeller): saved in their fee columns without marking the fees real, and added to the estimate.
const CHARGE_FIELDS = { sellerVoucher: "sellerVoucher", promotion: "feePromotion" };

/** The money side of an order. Only keys present in the request are returned, so absent ones keep their saved value. */
function parseFinance(raw) {
  const finance = {};
  if ("fees" in raw) {
    const fees = raw.fees;
    if (fees === null) {
      for (const column of FEE_COLUMNS) finance[column] = null;
      finance.feesSource = null;
    } else {
      if (typeof fees !== "object" || Array.isArray(fees)) throw new InputError('fees must be an object, e.g. { "commission": 5.40 }, or null');
      const unknown = Object.keys(fees).filter((key) => !Object.hasOwn(FEE_FIELDS, key));
      if (unknown.length) throw new InputError(`Unknown fees key: ${unknown.join(", ")}. Use ${Object.keys(FEE_FIELDS).join(", ")}`);
      for (const [key, column] of Object.entries(FEE_FIELDS)) {
        finance[column] = (key === "other" ? signedMoney : money)(fees[key], `fees.${key}`);
      }
      finance.feesSource = "sync";
    }
  }
  if ("charges" in raw) {
    const charges = raw.charges;
    if (raw.fees && typeof raw.fees === "object") throw new InputError("Send either fees or charges, not both: with fees, put sellerVoucher and promotion inside fees");
    if (charges === null) {
      for (const column of Object.values(CHARGE_FIELDS)) finance[column] = null;
    } else {
      if (typeof charges !== "object" || Array.isArray(charges)) throw new InputError('charges must be an object, e.g. { "sellerVoucher": 2.00 }, or null');
      const unknown = Object.keys(charges).filter((key) => !Object.hasOwn(CHARGE_FIELDS, key));
      if (unknown.length) throw new InputError(`Unknown charges key: ${unknown.join(", ")}. Use ${Object.keys(CHARGE_FIELDS).join(", ")}`);
      // Only the keys sent change; the others keep their saved value.
      for (const [key, column] of Object.entries(CHARGE_FIELDS)) if (key in charges) finance[column] = money(charges[key], `charges.${key}`);
    }
  }
  if ("payout" in raw) finance.payout = signedMoney(raw.payout, "payout");
  if ("payoutAt" in raw) finance.paidOutAt = timestamp(raw.payoutAt, "payoutAt");
  const final = feesFinal(raw);
  if (final !== undefined) finance.feesFinal = final;
  else if (raw.fees === null) finance.feesFinal = null;
  return finance;
}

/**
 * Whether the pushed fees and payout are final (e.g. Shopee escrow after completion) or still estimates:
 * "feesFinal": true/false, or "feesStatus": "final"/"estimated". null = unknown; undefined = not sent.
 */
function feesFinal(raw) {
  const hasFinal = "feesFinal" in raw;
  const hasStatus = "feesStatus" in raw;
  if (!hasFinal && !hasStatus) return undefined;
  let fromFinal;
  if (hasFinal) {
    if (raw.feesFinal !== null && typeof raw.feesFinal !== "boolean") throw new InputError("feesFinal must be true, false or null");
    fromFinal = raw.feesFinal;
  }
  let fromStatus;
  if (hasStatus) {
    const s = raw.feesStatus == null ? null : String(raw.feesStatus).trim().toLowerCase();
    if (s !== null && s !== "final" && s !== "estimated" && s !== "estimate") throw new InputError('feesStatus must be "final", "estimated" or null');
    fromStatus = s === null ? null : s === "final";
  }
  if (hasFinal && hasStatus && fromFinal !== fromStatus) throw new InputError("feesFinal and feesStatus disagree; send one of them");
  return hasFinal ? fromFinal : fromStatus;
}

function qty(raw, label, min) {
  if (!Number.isInteger(raw) || raw < min || raw > MAX_QTY) throw new InputError(`${label} must be a whole number from ${min}`);
  return raw;
}

function timestamp(raw, label = "orderedAt") {
  if (raw == null || raw === "") return null;
  // Numbers are Unix time, in seconds or milliseconds. Strings should carry a time zone, e.g. +08:00.
  const ms = typeof raw === "number" ? (raw < 1e12 ? raw * 1000 : raw) : typeof raw === "string" ? Date.parse(raw) : NaN;
  if (!Number.isFinite(ms)) throw new InputError(`${label} must be a date, e.g. 2026-10-27T14:30:00+08:00`);
  return new Date(Math.round(ms / 1000) * 1000);
}

export function parseOrder(raw) {
  if (!raw || typeof raw !== "object") throw new InputError("Each order must be an object");
  const platform = PLATFORMS[String(raw.platform ?? "").trim().toLowerCase()];
  if (!platform) throw new InputError("platform must be shopee, lazada or tiktok");
  const status = mapStatus(raw.status);
  if (!status) throw new InputError(`status must be one of: ${[...Object.keys(STATUSES), ...KEEP_STATUS].join(", ")} (any case)`);
  if (!Array.isArray(raw.items) || raw.items.length === 0) throw new InputError("items must be a non-empty list");
  if (raw.items.length > MAX_ITEMS_PER_ORDER) throw new InputError(`At most ${MAX_ITEMS_PER_ORDER} items per order`);
  return {
    platform,
    orderNo: text(raw.orderNo, 80, "orderNo", true),
    bigsellerOrderId: text(raw.bigsellerOrderId, 80, "bigsellerOrderId"),
    // "keep" (IN_CANCEL) is resolved against the saved order in syncOrder.
    status,
    // The status exactly as the platform named it, e.g. TO_CONFIRM_RECEIVE or IN_CANCEL, for display.
    platformStatus: String(raw.status).trim().slice(0, 40),
    buyerName: text(raw.buyerName, 150, "buyerName"),
    total: money(raw.total, "total"),
    orderedAt: timestamp(raw.orderedAt),
    finance: parseFinance(raw),
    items: raw.items.map((item, i) => {
      const label = `items[${i}]`;
      if (!item || typeof item !== "object") throw new InputError(`${label} must be an object`);
      return {
        sku: text(item.sku, 120, `${label}.sku`, true),
        name: text(item.name, 255, `${label}.name`),
        qty: qty(item.qty, `${label}.qty`, 1),
        unitPrice: money(item.unitPrice, `${label}.unitPrice`),
      };
    }),
  };
}

const lower = (s) => s.toLowerCase();

/**
 * Finds the variant behind each SKU: the platform's own SKU mapping first (pack SKUs count as
 * pack_qty pieces; a no-stock SKU maps to no variant), then our variant SKU.
 * Returns lookup(platform, sku) -> { variantId, packQty, noStock } | null.
 */
async function skuResolver(entries) {
  const skus = [...new Set(entries.map((e) => e.sku))];
  const [platformSkus, variants] = await Promise.all([
    prisma.platformSku.findMany({
      where: { platformSku: { in: skus } },
      select: { platform: true, platformSku: true, variantId: true, packQty: true, noStock: true },
    }),
    prisma.productVariant.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true } }),
  ]);
  const byPlatform = new Map(platformSkus.map((p) => [`${p.platform}|${lower(p.platformSku)}`, p]));
  const byVariant = new Map(variants.map((v) => [lower(v.sku), v.id]));
  return (platform, sku) => {
    const mapped = byPlatform.get(`${platform}|${lower(sku)}`);
    if (mapped?.noStock) return { variantId: null, packQty: 1, noStock: true };
    if (mapped) return { variantId: mapped.variantId, packQty: Math.max(1, mapped.packQty), noStock: false };
    const variantId = byVariant.get(lower(sku));
    return variantId ? { variantId, packQty: 1, noStock: false } : null;
  };
}

const num = (d) => (d == null ? null : Number(d));
const itemKey = (i) => `${i.sku}|${i.name ?? ""}|${i.qty}|${i.unitPrice ?? ""}|${i.variantId ?? ""}|${i.packQty}|${i.noStock ? 1 : 0}`;

/** Every finance field this push sends already holds the same value. */
function sameFinance(existing, finance) {
  return Object.entries(finance).every(([key, value]) => {
    if (key === "paidOutAt") return (existing.paidOutAt?.getTime() ?? null) === (value?.getTime() ?? null);
    if (key === "feesSource" || key === "feesFinal") return existing[key] === value;
    return num(existing[key]) === value;
  });
}

function sameOrder(existing, order) {
  return (
    sameFinance(existing, order.finance) &&
    existing.status === order.status &&
    existing.platformStatus === order.platformStatus &&
    existing.bigsellerOrderId === order.bigsellerOrderId &&
    existing.buyerName === order.buyerName &&
    num(existing.total) === order.total &&
    (existing.orderedAt?.getTime() ?? null) === (order.orderedAt?.getTime() ?? null) &&
    existing.items.map((i) => itemKey({ ...i, unitPrice: num(i.unitPrice) })).sort().join("\n") === order.items.map(itemKey).sort().join("\n")
  );
}

async function syncOrder(order, apply) {
  return prisma.$transaction(async (tx) => {
    // Lock the order so two pushes of the same order can't interleave their item rewrites. This must
    // be the transaction's first read: InnoDB takes its snapshot at the first plain read, and a
    // snapshot from before the lock wait would miss what the other push just wrote.
    const [found] = await tx.$queryRaw`SELECT id FROM marketplace_orders WHERE platform = ${order.platform} AND order_no = ${order.orderNo} FOR UPDATE`;
    const existing = found ? await tx.marketplaceOrder.findUnique({ where: { id: found.id }, include: { items: true } }) : null;
    // Fees from an uploaded income report are the settled figures: a push never overwrites them.
    if (existing?.feesSource === "report") order = { ...order, finance: {} };
    // IN_CANCEL: keep the saved status; a new order waits as unpaid until the cancellation is decided.
    if (order.status === "keep") order = { ...order, status: existing?.status ?? "unpaid" };

    const result = !existing ? "created" : sameOrder(existing, order) ? "unchanged" : "updated";
    if (!apply || result === "unchanged") return { result, status: order.status };

    const data = {
      bigsellerOrderId: order.bigsellerOrderId,
      status: order.status,
      platformStatus: order.platformStatus,
      buyerName: order.buyerName,
      total: order.total,
      orderedAt: order.orderedAt,
      ...order.finance,
    };
    const items = order.items.map(({ sku, name, qty, unitPrice, variantId, packQty, noStock }) => ({ sku, name, qty, unitPrice, variantId, packQty, noStock }));
    let id = existing?.id;
    if (existing) {
      await tx.marketplaceOrderItem.deleteMany({ where: { orderId: id } });
      await tx.marketplaceOrder.update({ where: { id }, data: { ...data, items: { create: items } } });
    } else {
      id = (await tx.marketplaceOrder.create({ data: { platform: order.platform, orderNo: order.orderNo, ...data, items: { create: items } } })).id;
    }
    // Cost only, never stock: takes the sold pieces out of the costing ledger, or puts them back.
    await costSale(tx, "marketplace", id, `${order.platform} ${order.orderNo} ${order.status}`);
    return { result, status: order.status };
  });
}

const TO_SHIP = ["paid", "sent_to_bigseller"];

async function lockedForWebsite(db, variantIds) {
  if (!variantIds.length) return new Map();
  const rows = await db.orderItem.groupBy({
    by: ["variantId"],
    where: { variantId: { in: variantIds }, order: { status: { in: TO_SHIP } } },
    _sum: { qty: true },
  });
  return new Map(rows.map((r) => [r.variantId, r._sum.qty ?? 0]));
}

const isDryRun = (req) => ["1", "true", "yes"].includes(String(req.query.dryRun ?? "").toLowerCase());

syncRouter.post("/orders", async (req, res, next) => {
  try {
    const list = req.body?.orders;
    if (!Array.isArray(list) || list.length === 0) {
      res.status(400).json({ error: 'Send { "orders": [ ... ] } with at least one order' });
      return;
    }
    if (list.length > MAX_ORDERS) {
      res.status(400).json({ error: `At most ${MAX_ORDERS} orders per request; send the rest in another request` });
      return;
    }
    const apply = !isDryRun(req);
    const parsed = list.map((raw, index) => {
      try {
        return { index, order: parseOrder(raw) };
      } catch (err) {
        if (!(err instanceof InputError)) throw err;
        return { index, error: err.message, platform: raw?.platform ?? null, orderNo: raw?.orderNo ?? null };
      }
    });
    const resolve = await skuResolver(parsed.flatMap((p) => (p.order ? p.order.items : [])));
    for (const { order } of parsed) {
      if (!order) continue;
      for (const item of order.items) Object.assign(item, resolve(order.platform, item.sku) ?? { variantId: null, packQty: 1, noStock: false });
    }

    const results = [];
    for (const p of parsed) {
      if (!p.order) {
        results.push({ index: p.index, platform: p.platform, orderNo: p.orderNo, result: "error", error: p.error });
        continue;
      }
      const { order } = p;
      const unmatched = [...new Set(order.items.filter((i) => !i.variantId && !i.noStock).map((i) => i.sku))];
      let synced;
      for (let attempt = 1; !synced; attempt++) {
        try {
          synced = await syncOrder(order, apply);
        } catch (err) {
          // Pushes of the same new order at once: one creates it, the others hit the unique key or an
          // InnoDB gap-lock deadlock, roll back, and run again as an update of it.
          if (!(err instanceof Prisma.PrismaClientKnownRequestError && RETRY_CODES.has(err.code)) || attempt === 3) throw err;
        }
      }
      // status: as saved (IN_CANCEL resolved); platformStatus: as sent.
      results.push({ index: p.index, platform: order.platform, orderNo: order.orderNo, platformStatus: order.platformStatus, ...synced, unmatched });
    }

    const count = (result) => results.filter((r) => r.result === result).length;
    if (apply) {
      clearSoldCache();
      await recordRuns(results);
    }
    res.json({
      dryRun: !apply,
      summary: { created: count("created"), updated: count("updated"), unchanged: count("unchanged"), failed: count("error") },
      unmatchedSkus: [...new Set(results.flatMap((r) => r.unmatched ?? []))],
      orders: results,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * One sync_runs row per platform in a saved push, with its counts, for GET /status. Orders whose platform
 * couldn't be read are counted under platform null. Never fails the push.
 */
async function recordRuns(results) {
  const byPlatform = new Map();
  for (const r of results) {
    const platform = PLATFORMS[String(r.platform ?? "").trim().toLowerCase()] ?? null;
    const run = byPlatform.get(platform) ?? { platform, created: 0, updated: 0, unchanged: 0, failed: 0 };
    if (r.result === "error") run.failed++;
    else run[r.result]++;
    byPlatform.set(platform, run);
  }
  try {
    await prisma.syncRun.createMany({ data: [...byPlatform.values()] });
  } catch (err) {
    console.error("[sync] could not record the run:", err.message);
  }
}

const SYNC_PLATFORMS = ["shopee", "lazada", "tiktok"];

/**
 * GET /status: per platform, the last push and its counts, orders saved (by status), orders sold whose
 * fees aren't final yet, and the SKUs pushed that match no product (with how many orders carry them).
 */
syncRouter.get("/status", async (_req, res, next) => {
  try {
    const [lastRuns, saved, notFinal, unmatched, stock, rates, products] = await Promise.all([
      Promise.all(SYNC_PLATFORMS.map((platform) => prisma.syncRun.findFirst({ where: { platform }, orderBy: { id: "desc" } }))),
      prisma.marketplaceOrder.groupBy({ by: ["platform", "status"], _count: { _all: true } }),
      prisma.marketplaceOrder.groupBy({
        by: ["platform"],
        where: { status: { in: MARKETPLACE_SOLD_STATUSES }, OR: [{ feesSource: null }, { feesSource: "sync", feesFinal: { not: true } }] },
        _count: { _all: true },
      }),
      prisma.$queryRaw`
        SELECT o.platform, i.sku, COUNT(DISTINCT o.id) AS orders, SUM(i.qty) AS qty, MAX(COALESCE(o.ordered_at, o.created_at)) AS lastSeenAt
        FROM marketplace_order_items i JOIN marketplace_orders o ON o.id = i.order_id
        WHERE i.variant_id IS NULL AND i.no_stock = false
        GROUP BY o.platform, i.sku ORDER BY orders DESC`,
      prisma.inventory.aggregate({ _max: { syncedAt: true } }),
      rateOverview(),
      productSyncStatus(),
    ]);
    const lastFailedRun = await prisma.syncRun.findFirst({ where: { platform: null }, orderBy: { id: "desc" } });
    res.json({
      serverTime: new Date(),
      lastStockSyncAt: stock._max.syncedAt ?? null,
      // The last saved POST /products, and how many products it created still wait to be set up.
      lastProductSyncAt: products.lastProductSyncAt,
      productsToSetUp: products.productsToSetUp,
      // When estimate fee rates last changed (any platform); per platform under feeRates.
      feeRatesChangedAt: rates.lastChangedAt,
      platforms: SYNC_PLATFORMS.map((platform, i) => {
        const run = lastRuns[i];
        const counts = saved.filter((s) => s.platform === platform);
        const r = rates.platforms.find((x) => x.platform === platform);
        return {
          platform,
          lastSyncAt: run?.createdAt ?? null,
          lastRun: run ? { at: run.createdAt, created: run.created, updated: run.updated, unchanged: run.unchanged, failed: run.failed } : null,
          ordersSaved: counts.reduce((s, c) => s + c._count._all, 0),
          byStatus: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
          soldWithoutFinalFees: notFinal.find((n) => n.platform === platform)?._count._all ?? 0,
          unmatchedSkus: unmatched
            .filter((u) => u.platform === platform)
            .map((u) => ({ sku: u.sku, orders: Number(u.orders), qty: Number(u.qty), lastSeenAt: u.lastSeenAt })),
          // The rates estimated fees use today, any change scheduled for later, and the last change.
          feeRates: { current: r.current, upcoming: r.upcoming, lastChange: r.lastChange },
        };
      }),
      // Orders whose platform couldn't be read, from the last push that had any.
      unknownPlatform: lastFailedRun ? { at: lastFailedRun.createdAt, failed: lastFailedRun.failed } : null,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /fee-rates?platform=&history=: the default rates estimated fees use (src/fee-rates.js), per
 * platform: in effect today, scheduled, and the change history (newest first, default 50).
 */
syncRouter.get("/fee-rates", async (req, res, next) => {
  try {
    const platform = req.query.platform == null || req.query.platform === "" ? null : PLATFORMS[String(req.query.platform).trim().toLowerCase()];
    if (req.query.platform && !platform) return void res.status(400).json({ error: "platform must be shopee, lazada or tiktok" });
    const historyLimit = Math.min(500, Math.max(1, Math.floor(Number(req.query.history) || 50)));
    const overview = await rateOverview({ historyLimit });
    res.json({
      fields: RATE_FIELDS_HELP,
      lastChangedAt: overview.lastChangedAt,
      platforms: overview.platforms.filter((p) => !platform || p.platform === platform),
    });
  } catch (err) {
    next(err);
  }
});

const RATE_FIELDS_HELP = {
  commissionPct: "Commission, % of each item's price (a product's own rate from the fee rates sheet wins)",
  transactionPct: "Transaction / payment fee, % of the item total",
  servicePct: "Service programmes (free shipping, cashback), % of the item total",
  promotionPct: "Promotion / campaign / voucher programmes (e.g. Voucher Xtra), % of the item total",
  perOrder: "Fixed RM per order: the RM 1 fulfillment cost per order (all platforms, default 1), plus any fixed platform charge",
};

/**
 * PUT /fee-rates: change estimate rates from a date on. Body: one change, or { changes: [...] }. A change:
 * { platform, effectiveFrom?: "YYYY-MM-DD" (default today, Malaysia), commissionPct?, transactionPct?,
 * servicePct?, promotionPct?, perOrder?, note? } (or the rates under "rates"); rates left out keep the
 * value in effect on that date. ?dryRun=1 reports what would change and which orders would be
 * re-estimated, without saving. Only orders without real fees are re-estimated.
 */
syncRouter.put("/fee-rates", async (req, res, next) => {
  try {
    const list = Array.isArray(req.body?.changes) ? req.body.changes : req.body && typeof req.body === "object" && !("changes" in req.body) ? [req.body] : null;
    if (!list?.length) return void res.status(400).json({ error: 'Send one change { "platform": "shopee", "commissionPct": 11 } or { "changes": [ ... ] }' });
    if (list.length > 50) return void res.status(400).json({ error: "At most 50 changes per request" });
    const dryRun = isDryRun(req);
    let results;
    try {
      results = await changeRates(list, { dryRun });
    } catch (err) {
      if (err instanceof RateError) return void res.status(400).json({ error: err.message });
      throw err;
    }
    res.json({ dryRun, results, ...(dryRun ? {} : { current: (await rateOverview()).platforms.map((p) => ({ platform: p.platform, ...p.current })) }) });
  } catch (err) {
    next(err);
  }
});

const ORDER_LIMIT = 1000;

/**
 * GET /orders?platform=&since=&status=&orderNo=&limit=&after= : a light list of saved orders, oldest
 * change first, to check what the site holds. since = changed at or after (ISO time or Unix seconds);
 * orderNo = comma-separated order numbers (up to 500); after = the "next" cursor from the last page.
 */
syncRouter.get("/orders", async (req, res, next) => {
  try {
    const q = req.query;
    const where = {};
    if (q.platform != null && q.platform !== "") {
      const platform = PLATFORMS[String(q.platform).trim().toLowerCase()];
      if (!platform) return void res.status(400).json({ error: "platform must be shopee, lazada or tiktok" });
      where.platform = platform;
    }
    if (q.status != null && q.status !== "") {
      const status = mapStatus(q.status);
      if (!status || status === "keep") return void res.status(400).json({ error: `Unknown status: ${q.status}` });
      where.status = status;
    }
    let since = null;
    if (q.since != null && q.since !== "") {
      try {
        since = timestamp(/^\d+$/.test(String(q.since)) ? Number(q.since) : String(q.since), "since");
      } catch (err) {
        return void res.status(400).json({ error: err.message });
      }
    }
    if (q.orderNo != null && q.orderNo !== "") {
      const list = String(q.orderNo).split(",").map((s) => s.trim()).filter(Boolean);
      if (list.length > 500) return void res.status(400).json({ error: "At most 500 order numbers" });
      where.orderNo = { in: list };
    }
    const limit = Math.min(ORDER_LIMIT, Math.max(1, Math.floor(Number(q.limit) || 200)));
    // Keyset paging on (updatedAt, id), so new changes during paging never skip or repeat a row.
    let cursor = null;
    if (q.after) {
      const m = String(q.after).match(/^(\d+)_(\d+)$/);
      if (!m) return void res.status(400).json({ error: "after must be the next cursor from the previous page" });
      cursor = { at: new Date(Number(m[1]) * 1000), id: Number(m[2]) };
    }
    const and = [where];
    if (since) and.push({ updatedAt: { gte: since } });
    if (cursor) and.push({ OR: [{ updatedAt: { gt: cursor.at } }, { updatedAt: cursor.at, id: { gt: cursor.id } }] });
    const rows = await prisma.marketplaceOrder.findMany({
      where: { AND: and },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: limit + 1,
      select: {
        id: true,
        platform: true,
        orderNo: true,
        status: true,
        platformStatus: true,
        orderedAt: true,
        updatedAt: true,
        total: true,
        feesSource: true,
        feesFinal: true,
        payout: true,
        paidOutAt: true,
        items: { select: { sku: true, qty: true, variantId: true, noStock: true, packQty: true } },
      },
    });
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    res.json({
      orders: page.map((o) => ({
        platform: o.platform,
        orderNo: o.orderNo,
        status: o.status,
        platformStatus: o.platformStatus,
        orderedAt: o.orderedAt,
        updatedAt: o.updatedAt,
        total: num(o.total),
        feesSource: o.feesSource,
        feesFinal: o.feesFinal,
        payout: num(o.payout),
        payoutAt: o.paidOutAt,
        items: o.items.length,
        unmatchedSkus: [...new Set(o.items.filter((i) => i.variantId == null && !i.noStock).map((i) => i.sku))],
      })),
      next: rows.length > limit ? `${Math.floor(last.updatedAt.getTime() / 1000)}_${last.id}` : null,
    });
  } catch (err) {
    next(err);
  }
});

/** Stock count SKUs: our variant SKU, or a single-piece platform SKU that points at exactly one variant. */
async function stockSkuResolver(skus) {
  const [variants, platformSkus] = await Promise.all([
    prisma.productVariant.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true } }),
    prisma.platformSku.findMany({ where: { platformSku: { in: skus }, packQty: 1, noStock: false, variantId: { not: null } }, select: { platformSku: true, variantId: true } }),
  ]);
  const byVariant = new Map(variants.map((v) => [lower(v.sku), v.id]));
  const byPlatform = new Map();
  for (const p of platformSkus) {
    const key = lower(p.platformSku);
    byPlatform.set(key, (byPlatform.get(key) ?? new Set()).add(p.variantId));
  }
  return (sku) => {
    const id = byVariant.get(lower(sku));
    if (id) return id;
    const ids = byPlatform.get(lower(sku));
    return ids?.size === 1 ? [...ids][0] : null;
  };
}

syncRouter.post("/stock", async (req, res, next) => {
  try {
    const list = req.body?.items;
    if (!Array.isArray(list) || list.length === 0) {
      res.status(400).json({ error: 'Send { "items": [ { "sku": "...", "qty": 10 } ] }' });
      return;
    }
    if (list.length > MAX_STOCK_ITEMS) {
      res.status(400).json({ error: `At most ${MAX_STOCK_ITEMS} SKUs per request` });
      return;
    }
    let note;
    try {
      note = text(req.body.note, 200, "note") ?? "stock count";
    } catch (err) {
      res.status(400).json({ error: err.message });
      return;
    }
    const apply = !isDryRun(req);
    const basis = String(req.body.basis ?? "on_shelf").trim().toLowerCase();
    if (basis !== "on_shelf" && basis !== "available") {
      res.status(400).json({ error: 'basis must be "on_shelf" (a physical count, default) or "available" (already excludes paid website orders)' });
      return;
    }

    const rows = list.map((raw, index) => {
      try {
        if (!raw || typeof raw !== "object") throw new InputError("Each item must be an object");
        return { index, sku: text(raw.sku, 120, "sku", true), qty: qty(raw.qty, "qty", 0) };
      } catch (err) {
        if (!(err instanceof InputError)) throw err;
        return { index, sku: raw?.sku ?? null, result: "error", error: err.message };
      }
    });
    const resolve = await stockSkuResolver([...new Set(rows.filter((r) => !r.result).map((r) => r.sku))]);
    const seen = new Map();
    for (const r of rows) {
      if (r.result) continue;
      r.variantId = resolve(r.sku);
      if (!r.variantId) Object.assign(r, { result: "unmatched", error: "No product variant has this SKU" });
      else if (seen.has(r.variantId)) Object.assign(r, { result: "error", error: `Same product as ${seen.get(r.variantId)} earlier in this list` });
      else seen.set(r.variantId, r.sku);
    }

    const counted = rows.filter((r) => !r.result);
    await prisma.$transaction(
      async (tx) => {
        const ids = counted.map((r) => r.variantId);
        const current = ids.length
          ? await tx.$queryRaw`SELECT variant_id AS variantId, available FROM inventory WHERE variant_id IN (${Prisma.join(ids)}) FOR UPDATE`
          : [];
        const before = new Map(current.map((c) => [Number(c.variantId), Number(c.available)]));
        const locked = basis === "on_shelf" ? await lockedForWebsite(tx, ids) : new Map();
        const now = new Date();
        for (const r of counted) {
          r.before = before.get(r.variantId) ?? null;
          r.locked = locked.get(r.variantId) ?? 0;
          r.after = r.qty - r.locked;
          r.delta = r.after - (r.before ?? 0);
          r.result = r.before === r.after ? "unchanged" : "updated";
          if (!apply) continue;
          await tx.inventory.upsert({
            where: { variantId: r.variantId },
            create: { variantId: r.variantId, available: r.after, syncedAt: now },
            update: { available: r.after, syncedAt: now },
          });
          await logStockMovement(tx, { variantId: r.variantId, delta: r.delta, reason: "stock_count", note });
        }
      },
      { timeout: 60_000 },
    );

    const count = (result) => rows.filter((r) => r.result === result).length;
    let oversold = [];
    if (apply) {
      oversold = await oversoldRows(counted.map((r) => r.variantId));
      if (oversold.length) void alertOversold(oversold, "After a stock count: more pieces are locked for paid website orders than were counted.");
    }
    res.json({
      dryRun: !apply,
      basis,
      oversold,
      summary: { updated: count("updated"), unchanged: count("unchanged"), unmatched: count("unmatched"), failed: count("error") },
      items: rows.map(({ index, sku, result, before, after, delta, locked, error }) => ({ index, sku, result, ...(error ? { error } : { before, after, delta, locked }) })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /products: BigSeller's SKU list, { "products": [ { sku, name, variation?, parentSku?, productName?,
 * weightG?, lengthCm?, widthCm?, heightCm?, imageUrl? } ] }. Creates what the site doesn't have (hidden, no price,
 * stock 0) and leaves every known SKU alone; see src/product-sync.js.
 */
syncRouter.post("/products", async (req, res, next) => {
  try {
    const list = req.body?.products;
    if (!Array.isArray(list) || list.length === 0) {
      res.status(400).json({ error: 'Send { "products": [ { "sku": "...", "name": "..." } ] }' });
      return;
    }
    if (list.length > MAX_SYNC_PRODUCTS) {
      res.status(400).json({ error: `At most ${MAX_SYNC_PRODUCTS} SKUs per request; send the rest in another request` });
      return;
    }
    res.json(await syncProducts(list, { apply: !isDryRun(req) }));
  } catch (err) {
    next(err);
  }
});
