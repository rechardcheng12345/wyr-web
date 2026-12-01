import { Prisma } from "@prisma/client";
import { prisma } from "./db.js";
import { MARKETPLACE_SOLD_STATUSES, WEBSITE_SOLD_STATUSES } from "./sold.js";

// Moving average costing: the single place that decides what stock and sales cost.
//
// Every item has a costing quantity and an average cost per piece (item_costs). It is kept apart from
// website stock (inventory.available), which comes from BigSeller and is never changed here.
// - Receiving a purchase adds pieces at their cost: avg = (qty × avg + in × cost) ÷ (qty + in). When the
//   item had no cost or no pieces left (zero or oversold), the average restarts at the purchase cost.
// - A sale (website order, marketplace order, B2B delivery order) takes pieces out at the average of that
//   moment. The ledger row (cost_movements) keeps that cost, so later purchases never change past profit.
// - A sale that is cancelled or returned puts its pieces back at the cost they left with.
// - The opening cost sheet sets quantity and average outright, and starts costing: sales from before
//   that moment are already reflected in the opening quantities, so they are never costed.
// Each sale source is costed by comparing what it should have taken (from its current state) with what
// the ledger says it took, so running it again is safe and only applies the difference.

export const COSTING_START_KEY = "_costing_started_at";
export const SOURCES = ["opening", "adjustment", "purchase", "website", "marketplace", "b2b"];

const round4 = (n) => Math.round(n * 10000) / 10000;
const dec = (n) => (n == null ? null : new Prisma.Decimal(round4(n).toFixed(4)));
const num = (d) => (d == null ? null : Number(d));

// Order, payment and document times are stored to the whole second (TIMESTAMP(0)), so the start is too:
// with milliseconds, a sale in the same second as the opening upload (saved as hh:mm:ss.000) would count
// as before the start and never be costed.
const toSecond = (ms) => new Date(Math.floor(ms / 1000) * 1000);

/** When costing started (the first opening cost sheet), to the whole second, or null if it hasn't. */
export async function costingStartedAt(db = prisma) {
  const row = await db.setting.findUnique({ where: { key: COSTING_START_KEY }, select: { value: true } });
  const t = row ? Date.parse(row.value) : NaN;
  // Rounded down on read too, for a start saved with milliseconds before this rule.
  return Number.isNaN(t) ? null : toSecond(t);
}

/** Locks the costing rows of these variants (creating empty ones), in variant order. Returns Map id -> { qty, avg }. */
async function lockItems(tx, variantIds) {
  const ids = [...new Set(variantIds)].sort((a, b) => a - b);
  if (!ids.length) return new Map();
  await tx.$executeRaw`INSERT IGNORE INTO item_costs (variant_id) VALUES ${Prisma.join(ids.map((id) => Prisma.sql`(${id})`))}`;
  const rows = await tx.$queryRaw`SELECT variant_id AS variantId, qty, avg_cost AS avgCost FROM item_costs WHERE variant_id IN (${Prisma.join(ids)}) ORDER BY variant_id FOR UPDATE`;
  return new Map(rows.map((r) => [Number(r.variantId), { qty: Number(r.qty), avg: num(r.avgCost) }]));
}

/**
 * The movement a change makes to an item's state: its unit cost and the state after it. Pure.
 * Pieces going out leave at the average, except with atCost: taking back pieces that came in at a known
 * cost (an undone purchase receipt) removes exactly their value, so the average is as if they never came.
 */
export function nextState(state, qty, unitCost = null, atCost = false) {
  if (qty < 0 && atCost && unitCost != null && state.avg != null) {
    const left = state.qty + qty;
    const avg = left > 0 ? Math.max(0, (state.qty * state.avg + qty * unitCost) / left) : state.avg;
    return { unitCost, qty: left, avg: round4(avg) };
  }
  if (qty < 0) return { unitCost: state.avg, qty: state.qty + qty, avg: state.avg };
  const cost = unitCost ?? state.avg;
  let avg = state.avg;
  if (cost != null && qty > 0) {
    avg = state.avg == null || state.qty <= 0 ? cost : (state.qty * state.avg + qty * cost) / (state.qty + qty);
  }
  return { unitCost: cost, qty: state.qty + qty, avg: avg == null ? null : round4(avg) };
}

/**
 * Applies movements in order: [{ variantId, qty, unitCost?, atCost?, source, sourceId?, note? }]. unitCost
 * is used for pieces coming in; pieces going out leave at the current average unless atCost (see nextState).
 */
export async function recordMoves(tx, moves) {
  moves = moves.filter((m) => m.qty !== 0);
  if (!moves.length) return [];
  const states = await lockItems(
    tx,
    moves.map((m) => m.variantId),
  );
  const rows = [];
  for (const m of moves) {
    const state = states.get(m.variantId);
    const next = nextState(state, m.qty, m.unitCost ?? null, m.atCost === true);
    rows.push({
      variantId: m.variantId,
      qty: m.qty,
      unitCost: dec(next.unitCost),
      source: m.source,
      sourceId: m.sourceId ?? null,
      qtyAfter: next.qty,
      avgAfter: dec(next.avg),
      note: m.note?.slice(0, 255) ?? null,
    });
    states.set(m.variantId, { qty: next.qty, avg: next.avg });
  }
  for (const [variantId, s] of states) {
    await tx.$executeRaw`UPDATE item_costs SET qty = ${s.qty}, avg_cost = ${dec(s.avg)}, updated_at = NOW() WHERE variant_id = ${variantId}`;
  }
  await tx.costMovement.createMany({ data: rows });
  return rows;
}

const physical = (variant) => variant?.product?.productType !== "digital";
const ITEM_VARIANT = { variantId: true, variant: { select: { product: { select: { productType: true } } } } };

function addWanted(map, variantId, pieces) {
  if (variantId != null && pieces > 0) map.set(variantId, (map.get(variantId) ?? 0) + pieces);
}

/** Pieces per variant a sale should have taken out now, given its current state. Digital items take none. */
async function wantedFor(db, source, sourceId, startedAt) {
  const wanted = new Map();
  if (source === "website") {
    const order = await db.order.findUnique({ where: { id: sourceId }, select: { status: true, paidAt: true, items: { select: { qty: true, ...ITEM_VARIANT } } } });
    if (order && WEBSITE_SOLD_STATUSES.includes(order.status) && order.paidAt && order.paidAt >= startedAt) {
      for (const i of order.items) if (physical(i.variant)) addWanted(wanted, i.variantId, i.qty ?? 0);
    }
  } else if (source === "marketplace") {
    const order = await db.marketplaceOrder.findUnique({
      where: { id: sourceId },
      select: { status: true, orderedAt: true, createdAt: true, items: { select: { qty: true, packQty: true, ...ITEM_VARIANT } } },
    });
    if (order && MARKETPLACE_SOLD_STATUSES.includes(order.status) && (order.orderedAt ?? order.createdAt) >= startedAt) {
      for (const i of order.items) if (physical(i.variant)) addWanted(wanted, i.variantId, i.qty * Math.max(1, i.packQty));
    }
  } else if (source === "b2b") {
    const doc = await db.document.findUnique({ where: { id: sourceId }, select: { type: true, status: true, orderId: true, issuedAt: true, lines: { select: { qty: true, ...ITEM_VARIANT } } } });
    // A delivery order for a website order is costed through that order, like its stock.
    if (doc && doc.type === "delivery_order" && doc.status === "issued" && doc.orderId == null && doc.issuedAt && doc.issuedAt >= startedAt) {
      for (const l of doc.lines) if (physical(l.variant)) addWanted(wanted, l.variantId, l.qty);
    }
  } else {
    throw new Error(`Not a sale source: ${source}`);
  }
  return wanted;
}

/**
 * Brings a sale's cost in line with its current state: takes out pieces it should have taken, puts back
 * pieces it no longer should (at the cost they left with). Call inside the transaction that changed it.
 */
export async function costSale(tx, source, sourceId, note = null) {
  const startedAt = await costingStartedAt(tx);
  if (!startedAt) return [];
  // A locking read: it sees what a concurrent costing of the same sale committed, and makes it wait.
  const ledger = await tx.$queryRaw`
    SELECT variant_id AS variantId, SUM(qty) AS qty, SUM(qty * unit_cost) AS value
    FROM cost_movements WHERE source = ${source} AND source_id = ${sourceId}
    GROUP BY variant_id FOR UPDATE`;
  const taken = new Map(ledger.map((r) => [Number(r.variantId), { pieces: -Number(r.qty), value: num(r.value) }]));
  const wanted = await wantedFor(tx, source, sourceId, startedAt);
  const moves = [];
  for (const variantId of [...new Set([...wanted.keys(), ...taken.keys()])].sort((a, b) => a - b)) {
    const want = wanted.get(variantId) ?? 0;
    const t = taken.get(variantId) ?? { pieces: 0, value: null };
    if (want > t.pieces) moves.push({ variantId, qty: -(want - t.pieces) });
    else if (want < t.pieces) {
      // value is the (negative) cost of the pieces still out; null parts were sold with no cost.
      const back = t.value != null && t.pieces > 0 ? -t.value / t.pieces : null;
      moves.push({ variantId, qty: t.pieces - want, unitCost: back });
    }
  }
  return recordMoves(
    tx,
    moves.map((m) => ({ ...m, source, sourceId, note })),
  );
}

/** Costs a website order in its own transaction, after its payment committed. Never throws. */
export async function costWebsiteOrder(orderId) {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      await costSale(tx, "website", orderId);
    });
  } catch (err) {
    console.error(`[costing] website order ${orderId} failed, the next check retries it: ${err.message}`);
  }
}

/** A purchase receipt adds its pieces of linked products at their landed cost. Ledger source "purchase", id = receipt. */
export async function costReceipt(tx, receiptId) {
  if (!(await costingStartedAt(tx))) return [];
  const already = await tx.costMovement.count({ where: { source: "purchase", sourceId: receiptId } });
  if (already) return [];
  const receipt = await tx.purchaseReceipt.findUnique({
    where: { id: receiptId },
    select: {
      purchaseOrder: { select: { poNumber: true } },
      lines: { orderBy: { id: "asc" }, select: { qty: true, landedUnitCost: true, line: { select: ITEM_VARIANT } } },
    },
  });
  return recordMoves(
    tx,
    receipt.lines
      .filter((l) => l.line.variantId != null && l.qty > 0 && physical(l.line.variant))
      .map((l) => ({ variantId: l.line.variantId, qty: l.qty, unitCost: l.landedUnitCost.toNumber(), source: "purchase", sourceId: receiptId, note: receipt.purchaseOrder.poNumber })),
  );
}

/** Takes an undone receipt's pieces back out at the cost they came in at. Call before deleting the receipt. */
export async function reverseReceipt(tx, receiptId, note) {
  const rows = await tx.$queryRaw`
    SELECT variant_id AS variantId, SUM(qty) AS qty, SUM(qty * unit_cost) AS value
    FROM cost_movements WHERE source = 'purchase' AND source_id = ${receiptId}
    GROUP BY variant_id FOR UPDATE`;
  const moves = rows
    .map((r) => ({ variantId: Number(r.variantId), pieces: Number(r.qty), value: num(r.value) }))
    .filter((r) => r.pieces > 0)
    .map((r) => ({ variantId: r.variantId, qty: -r.pieces, unitCost: r.value == null ? null : r.value / r.pieces, atCost: true, source: "purchase", sourceId: receiptId, note }));
  return recordMoves(tx, moves);
}

/**
 * Sets quantity and average outright, from the opening cost sheet: [{ variantId, qty, unitCost }].
 * The first one starts costing. Returns the start time.
 */
export async function setOpeningCosts(tx, rows, note) {
  let startedAt = await costingStartedAt(tx);
  const source = startedAt ? "adjustment" : "opening";
  const states = await lockItems(
    tx,
    rows.map((r) => r.variantId),
  );
  const data = [];
  for (const r of rows) {
    const s = states.get(r.variantId);
    const avg = round4(r.unitCost);
    if (s.qty === r.qty && s.avg === avg) continue;
    data.push({ variantId: r.variantId, qty: r.qty - s.qty, unitCost: dec(avg), source, qtyAfter: r.qty, avgAfter: dec(avg), note: note?.slice(0, 255) ?? null });
    await tx.$executeRaw`UPDATE item_costs SET qty = ${r.qty}, avg_cost = ${dec(avg)}, updated_at = NOW() WHERE variant_id = ${r.variantId}`;
  }
  if (data.length) await tx.costMovement.createMany({ data });
  if (!startedAt) {
    startedAt = toSecond(Date.now());
    const value = startedAt.toISOString();
    await tx.$executeRaw`INSERT INTO settings (\`key\`, value, updated_at) VALUES (${COSTING_START_KEY}, ${value}, NOW()) ON DUPLICATE KEY UPDATE value = value`;
  }
  return { startedAt, changed: data.length };
}

/** Website orders paid since costing started that have no cost yet (the post-payment step failed or ran before a restart). */
export async function reconcileWebsiteCosts() {
  const startedAt = await costingStartedAt();
  if (!startedAt) return 0;
  const rows = await prisma.$queryRaw`
    SELECT o.id FROM orders o
    WHERE o.status IN (${Prisma.join(WEBSITE_SOLD_STATUSES)}) AND o.paid_at >= ${startedAt}
      AND EXISTS (
        SELECT 1 FROM order_items oi
        JOIN product_variants v ON v.id = oi.variant_id
        JOIN products p ON p.id = v.product_id
        WHERE oi.order_id = o.id AND p.product_type = 'physical' AND oi.qty > 0)
      AND NOT EXISTS (SELECT 1 FROM cost_movements c WHERE c.source = 'website' AND c.source_id = o.id)
    ORDER BY o.paid_at LIMIT 200`;
  for (const r of rows) await costWebsiteOrder(Number(r.id));
  return rows.length;
}

const RECONCILE_MS = 10 * 60_000;

export function startCostingJob() {
  const tick = () => reconcileWebsiteCosts().catch((err) => console.error(`[costing] check failed: ${err.message}`));
  setTimeout(tick, 30_000).unref();
  return setInterval(tick, RECONCILE_MS).unref();
}

/** Costing quantity, average and value per variant: Map id -> { qty, avgCost, value }. */
export async function itemCosts(db = prisma) {
  const rows = await db.itemCost.findMany({ select: { variantId: true, qty: true, avgCost: true } });
  return new Map(
    rows.map((r) => {
      const avgCost = num(r.avgCost);
      return [r.variantId, { qty: r.qty, avgCost, value: avgCost == null ? null : Math.round(Math.max(0, r.qty) * avgCost * 100) / 100 }];
    }),
  );
}
