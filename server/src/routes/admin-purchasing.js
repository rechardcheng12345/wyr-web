import { Router } from "express";
import { requireAdmin } from "../auth.js";
import { costReceipt, reverseReceipt } from "../costing.js";
import { prisma } from "../db.js";
import { rateFor, todayMY } from "../fx.js";

// Purchases from suppliers. The owner pays when ordering, so a purchase is recorded as paid: supplier,
// date paid, currency and the rate paid, and the items at the price paid. Goods then arrive in one or
// more receipts. Each receipt carries its own extra costs (freight, duty, charges), spread over the goods
// in it by value, which gives every piece its landed cost. Receiving adds the pieces to the costing
// ledger at that landed cost (src/costing.js). It never changes website stock: that comes from BigSeller.

export const adminPurchasingRouter = Router();
adminPurchasingRouter.use(requireAdmin);

const MAX_LINES = 100;
const MAX_COSTS = 20;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Where a purchase was bought; each sets the form's default currency (Taobao charges in MYR, 1688 in RMB).
const SOURCES = ["taobao", "1688", "other"];

// GET /fx-rate?currency=CNY&date=YYYY-MM-DD: the day's rate (MYR per 1 unit) to prefill the form (src/fx.js).
adminPurchasingRouter.get("/fx-rate", async (req, res, next) => {
  try {
    let currency = String(req.query.currency ?? "CNY").trim().toUpperCase();
    if (currency === "RMB") currency = "CNY";
    const date = String(req.query.date ?? "");
    if (!/^[A-Z]{3}$/.test(currency)) return void res.status(400).json({ error: "currency must be three letters, e.g. CNY" });
    if (date && (!DATE_RE.test(date) || Number.isNaN(Date.parse(date)))) return void res.status(400).json({ error: "date must be YYYY-MM-DD" });
    // A future date has no rate yet: use today's.
    const day = !date || date > todayMY() ? todayMY() : date;
    res.json(await rateFor(currency, day));
  } catch (err) {
    next(err);
  }
});

class InputError extends Error {
  constructor(message, status = 400, fields = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

const round2 = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 10000) / 10000;
const num = (d) => (d == null ? null : Number(d));

const include = {
  lines: { orderBy: { id: "asc" }, include: { variant: { select: { productId: true } } } },
  receipts: { orderBy: { id: "asc" }, include: { lines: { orderBy: { id: "asc" } }, costs: { orderBy: { id: "asc" } } } },
};

function serialize(po) {
  const receivedBy = new Map();
  for (const r of po.receipts) for (const rl of r.lines) receivedBy.set(rl.lineId, (receivedBy.get(rl.lineId) ?? 0) + rl.qty);
  const lines = po.lines.map((l) => {
    const receivedQty = receivedBy.get(l.id) ?? 0;
    return {
      id: l.id,
      variantId: l.variantId,
      productId: l.variant?.productId ?? null,
      sku: l.sku,
      description: l.description,
      qty: l.qty,
      unitPrice: num(l.unitPrice),
      unitCost: num(l.unitCost),
      receivedQty,
      remaining: Math.max(0, l.qty - receivedQty),
    };
  });
  const receipts = po.receipts.map((r) => {
    const extraTotal = round2(r.costs.reduce((s, c) => s + num(c.amount), 0));
    return {
      id: r.id,
      receivedOn: r.receivedOn.toISOString().slice(0, 10),
      note: r.note ?? "",
      createdAt: r.createdAt,
      costs: r.costs.map((c) => ({ label: c.label, amount: num(c.amount) })),
      extraTotal,
      pieces: r.lines.reduce((s, l) => s + l.qty, 0),
      lines: r.lines.map((rl) => ({ lineId: rl.lineId, qty: rl.qty, landedUnitCost: num(rl.landedUnitCost) })),
    };
  });
  return {
    id: po.id,
    poNumber: po.poNumber,
    supplier: po.supplier,
    orderDate: po.orderDate.toISOString().slice(0, 10),
    status: po.status,
    source: po.source,
    currency: po.currency,
    exchangeRate: num(po.exchangeRate),
    paymentRef: po.paymentRef ?? "",
    notes: po.notes ?? "",
    createdAt: po.createdAt,
    receivedAt: po.receivedAt,
    // In the purchase's currency, and in RM at the rate paid: goods only.
    totalPaid: round2(lines.reduce((s, l) => s + l.qty * l.unitPrice, 0)),
    total: round2(lines.reduce((s, l) => s + l.qty * l.unitCost, 0)),
    extraCosts: round2(receipts.reduce((s, r) => s + r.extraTotal, 0)),
    orderedQty: lines.reduce((s, l) => s + l.qty, 0),
    receivedQty: lines.reduce((s, l) => s + l.receivedQty, 0),
    lines,
    receipts,
  };
}

function text(raw, max) {
  return typeof raw === "string" ? raw.trim().slice(0, max) || null : null;
}

function parseDate(raw) {
  return typeof raw === "string" && DATE_RE.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : null;
}

const toDate = (iso) => new Date(`${iso}T00:00:00Z`);

/** Extra costs on a receipt: [{ label, amount }] in RM. Blank rows are dropped. */
function parseCosts(raw, fields, prefix) {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > MAX_COSTS) fields[prefix] = `At most ${MAX_COSTS} extra costs`;
  const costs = [];
  list.slice(0, MAX_COSTS).forEach((c, i) => {
    const label = text(c?.label, 100);
    const blank = c?.amount === "" || c?.amount == null;
    if (!label && blank) return;
    const amount = blank ? NaN : Number(c.amount);
    if (!label) fields[`${prefix}.${i}.label`] = "Say what it was for";
    if (!Number.isFinite(amount) || amount < 0 || amount >= 1_000_000) fields[`${prefix}.${i}.amount`] = "Enter an amount in RM, 0 or more";
    costs.push({ label: label ?? "", amount: round2(amount) });
  });
  return costs;
}

function parsePurchase(body) {
  const fields = {};
  const supplier = text(body?.supplier, 150);
  if (!supplier) fields.supplier = "Required";
  const orderDate = parseDate(body?.orderDate);
  if (!orderDate) fields.orderDate = "Pick the date you paid";

  let currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim().toUpperCase() : "MYR";
  if (currency === "RMB") currency = "CNY"; // RMB is what people call it; CNY is the code
  if (!/^[A-Z]{3}$/.test(currency)) fields.currency = "Three letters, e.g. CNY";
  const source = body?.source == null || body.source === "" ? null : String(body.source).trim().toLowerCase();
  if (source !== null && !SOURCES.includes(source)) fields.source = `One of: ${SOURCES.join(", ")}`;
  let exchangeRate = 1;
  if (currency !== "MYR") {
    exchangeRate = Number(body?.exchangeRate);
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0 || exchangeRate >= 10_000) fields.exchangeRate = "RM for 1 unit of the currency, at the rate you paid";
  }

  const raw = Array.isArray(body?.lines) ? body.lines : [];
  if (raw.length === 0) fields.lines = "Add at least one item";
  if (raw.length > MAX_LINES) fields.lines = `At most ${MAX_LINES} items`;
  const lines = raw.slice(0, MAX_LINES).map((l, i) => {
    const description = text(l?.description, 255);
    if (!description) fields[`lines.${i}.description`] = "Required";
    const qty = Number(l?.qty);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 10_000_000) fields[`lines.${i}.qty`] = "Whole number above 0";
    const unitPrice = l?.unitPrice === null || l?.unitPrice === "" ? NaN : Number(l?.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice >= 1_000_000) fields[`lines.${i}.unitPrice`] = "Enter the price paid, 0 or more";
    return {
      variantId: Number.isInteger(l?.variantId) ? l.variantId : null,
      sku: text(l?.sku, 80),
      description: description ?? "",
      qty,
      unitPrice: round4(unitPrice),
      unitCost: round4(unitPrice * exchangeRate),
    };
  });

  // Goods that came with the purchase: received in full at once, with any extra costs.
  let receive = null;
  if (body?.receive) {
    const receivedOn = parseDate(body.receive.receivedOn) ?? orderDate;
    if (!receivedOn) fields["receive.receivedOn"] = "Pick the date they arrived";
    receive = { receivedOn, note: text(body.receive.note, 255), costs: parseCosts(body.receive.costs, fields, "receive.costs") };
  }

  if (Object.keys(fields).length) throw new InputError("Please fix the highlighted fields", 400, fields);
  return {
    data: { supplier, orderDate: toDate(orderDate), source, currency, exchangeRate, paymentRef: text(body?.paymentRef, 100), notes: text(body?.notes, 5000) },
    lines,
    receive,
  };
}

async function checkVariants(tx, lines) {
  const ids = [...new Set(lines.map((l) => l.variantId).filter((id) => id != null))];
  if (!ids.length) return;
  const found = await tx.productVariant.findMany({ where: { id: { in: ids } }, select: { id: true, sku: true } });
  const byId = new Map(found.map((v) => [v.id, v.sku]));
  for (const l of lines) {
    if (l.variantId == null) continue;
    if (!byId.has(l.variantId)) throw new InputError("A product on this purchase no longer exists. Pick it again.", 409);
    l.sku = byId.get(l.variantId);
  }
}

async function nextPoNumber(tx, orderDate) {
  const prefix = `P-${orderDate.getUTCFullYear()}-`;
  const last = await tx.purchaseOrder.findFirst({ where: { poNumber: { startsWith: prefix } }, orderBy: { poNumber: "desc" }, select: { poNumber: true } });
  const n = last ? Number(last.poNumber.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(n).padStart(4, "0")}`;
}

function handle(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof InputError) res.status(err.status).json({ error: err.message, fields: err.fields });
      else next(err);
    }
  };
}

/** Locks the purchase row: its first read in the transaction, so receipts of one purchase run one at a time. */
async function lockPo(tx, idParam) {
  const id = Number(idParam);
  if (!Number.isInteger(id)) throw new InputError("Purchase not found", 404);
  await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id} FOR UPDATE`;
  const po = await tx.purchaseOrder.findUnique({ where: { id }, include });
  if (!po) throw new InputError("Purchase not found", 404);
  return po;
}

async function respond(res, id, status = 200) {
  const po = await prisma.purchaseOrder.findUnique({ where: { id }, include });
  res.status(status).json(serialize(po));
}

/**
 * Landed cost per piece for the lines of one receipt: [{ unitCost, qty }] -> [landed]. Extra costs are
 * spread by goods value; if the goods are free (value 0), by pieces instead.
 */
export function landedCosts(lines, extras) {
  const value = lines.reduce((s, l) => s + l.qty * l.unitCost, 0);
  const pieces = lines.reduce((s, l) => s + l.qty, 0);
  return lines.map((l) => round4(value > 0 ? l.unitCost * (1 + extras / value) : l.unitCost + (pieces ? extras / pieces : 0)));
}

/** Records a receipt: [{ line, qty }] with qty > 0, checked against what is still to come. Returns its id. */
async function createReceipt(tx, po, { receivedOn, note, costs, lines }) {
  const extras = costs.reduce((s, c) => s + c.amount, 0);
  const landed = landedCosts(
    lines.map((l) => ({ unitCost: num(l.line.unitCost), qty: l.qty })),
    extras,
  );
  const receipt = await tx.purchaseReceipt.create({
    data: {
      purchaseOrderId: po.id,
      receivedOn: toDate(receivedOn),
      note,
      lines: { create: lines.map((l, i) => ({ lineId: l.line.id, qty: l.qty, landedUnitCost: landed[i] })) },
      costs: { create: costs },
    },
  });
  await costReceipt(tx, receipt.id);
  await refreshStatus(tx, po.id);
  return receipt.id;
}

/** paid -> partly_received -> received, from what the receipts add up to. */
async function refreshStatus(tx, poId) {
  const po = await tx.purchaseOrder.findUnique({ where: { id: poId }, include });
  if (po.status === "cancelled") return;
  const s = serialize(po);
  const status = s.receivedQty === 0 ? "paid" : s.lines.every((l) => l.remaining === 0) ? "received" : "partly_received";
  await tx.purchaseOrder.update({ where: { id: poId }, data: { status, receivedAt: status === "received" ? (po.receivedAt ?? new Date()) : null } });
}

adminPurchasingRouter.get(
  "/",
  handle(async (_req, res) => {
    const [orders, suppliers] = await Promise.all([
      prisma.purchaseOrder.findMany({ include, orderBy: [{ orderDate: "desc" }, { id: "desc" }] }),
      prisma.purchaseOrder.findMany({ distinct: ["supplier"], select: { supplier: true }, orderBy: { supplier: "asc" } }),
    ]);
    res.json({ orders: orders.map(serialize), suppliers: suppliers.map((s) => s.supplier) });
  }),
);

adminPurchasingRouter.post(
  "/",
  handle(async (req, res) => {
    const input = parsePurchase(req.body);
    const id = await prisma.$transaction(async (tx) => {
      await checkVariants(tx, input.lines);
      const created = await tx.purchaseOrder.create({
        data: { ...input.data, poNumber: await nextPoNumber(tx, input.data.orderDate), status: "paid", lines: { create: input.lines } },
      });
      if (input.receive) {
        const po = await lockPo(tx, created.id);
        await createReceipt(tx, po, { ...input.receive, lines: po.lines.map((line) => ({ line, qty: line.qty })) });
      }
      return created.id;
    });
    await respond(res, id, 201);
  }),
);

adminPurchasingRouter.put(
  "/:id",
  handle(async (req, res) => {
    const input = parsePurchase({ ...req.body, receive: null });
    const id = await prisma.$transaction(async (tx) => {
      const po = await lockPo(tx, req.params.id);
      if (po.status !== "paid" || po.receipts.length) {
        throw new InputError(po.status === "cancelled" ? "A cancelled purchase can't be edited" : "Goods have arrived for this purchase, so its items and prices are fixed. Undo the receipts first.", 409);
      }
      await checkVariants(tx, input.lines);
      await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: po.id } });
      await tx.purchaseOrder.update({ where: { id: po.id }, data: { ...input.data, lines: { create: input.lines } } });
      return po.id;
    });
    await respond(res, id);
  }),
);

adminPurchasingRouter.post(
  "/:id/receipts",
  handle(async (req, res) => {
    const id = await prisma.$transaction(async (tx) => {
      const po = await lockPo(tx, req.params.id);
      if (po.status === "cancelled") throw new InputError("A cancelled purchase can't be received", 409);
      if (po.status === "received") throw new InputError("Everything on this purchase has arrived already", 409);
      const fields = {};
      const receivedOn = parseDate(req.body?.receivedOn);
      if (!receivedOn) fields.receivedOn = "Pick the date they arrived";
      const costs = parseCosts(req.body?.costs, fields, "costs");
      const left = new Map(serialize(po).lines.map((l) => [l.id, l.remaining]));
      const byId = new Map(po.lines.map((l) => [l.id, l]));
      const lines = [];
      const raw = Array.isArray(req.body?.lines) ? req.body.lines : [];
      raw.forEach((r, i) => {
        const line = byId.get(Number(r?.lineId));
        const qty = r?.qty === "" || r?.qty == null ? 0 : Number(r.qty);
        if (!line) return void (fields[`lines.${i}.lineId`] = "Not an item on this purchase");
        if (!Number.isInteger(qty) || qty < 0) return void (fields[`lines.${i}.qty`] = "Whole number, 0 or more");
        if (qty > left.get(line.id)) return void (fields[`lines.${i}.qty`] = `Only ${left.get(line.id)} still to come`);
        if (qty > 0) lines.push({ line, qty });
      });
      if (!lines.length && !Object.keys(fields).length) fields.lines = "Enter how many pieces arrived";
      if (Object.keys(fields).length) throw new InputError("Please fix the highlighted fields", 400, fields);
      await createReceipt(tx, po, { receivedOn, note: text(req.body?.note, 255), costs, lines });
      return po.id;
    });
    await respond(res, id, 201);
  }),
);

// Undo a receipt entered by mistake: its pieces come back out of costing at the cost they came in at.
adminPurchasingRouter.delete(
  "/:id/receipts/:receiptId",
  handle(async (req, res) => {
    const id = await prisma.$transaction(async (tx) => {
      const po = await lockPo(tx, req.params.id);
      const receipt = po.receipts.find((r) => r.id === Number(req.params.receiptId));
      if (!receipt) throw new InputError("Receipt not found", 404);
      await reverseReceipt(tx, receipt.id, `${po.poNumber} receipt of ${receipt.receivedOn.toISOString().slice(0, 10)} undone`);
      await tx.purchaseReceipt.delete({ where: { id: receipt.id } });
      await refreshStatus(tx, po.id);
      return po.id;
    });
    await respond(res, id);
  }),
);

adminPurchasingRouter.post(
  "/:id/cancel",
  handle(async (req, res) => {
    const id = await prisma.$transaction(async (tx) => {
      const po = await lockPo(tx, req.params.id);
      if (po.status !== "paid" || po.receipts.length) throw new InputError("Only a purchase with nothing received can be cancelled", 409);
      await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: "cancelled" } });
      return po.id;
    });
    await respond(res, id);
  }),
);

adminPurchasingRouter.delete(
  "/:id",
  handle(async (req, res) => {
    await prisma.$transaction(async (tx) => {
      const po = await lockPo(tx, req.params.id);
      if (po.receipts.length) throw new InputError("Goods have arrived for this purchase, so it can't be deleted. Undo its receipts first.", 409);
      await tx.purchaseOrder.delete({ where: { id: po.id } });
    });
    res.json({ ok: true });
  }),
);
