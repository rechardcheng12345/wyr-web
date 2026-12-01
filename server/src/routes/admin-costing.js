import express, { Router } from "express";
import ExcelJS from "exceljs";
import { requireAdmin } from "../auth.js";
import { costingStartedAt, itemCosts, setOpeningCosts } from "../costing.js";
import { prisma } from "../db.js";

export const adminCostingRouter = Router();
adminCostingRouter.use(requireAdmin);

const round2 = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 10000) / 10000;
const num = (d) => (d == null ? null : d.toNumber());

function summarize(lines) {
  const received = lines.filter((l) => l.status === "received");
  const qty = received.reduce((s, l) => s + l.qty, 0);
  const spend = received.reduce((s, l) => s + l.qty * l.unitCost, 0);
  const latest = [...received].sort((a, b) => b.orderDate.localeCompare(a.orderDate) || b.poId - a.poId)[0] ?? null;
  const costs = received.map((l) => l.unitCost);
  return {
    receivedQty: qty,
    totalSpend: round2(spend),
    avgUnitCost: qty ? round4(spend / qty) : null,
    lastUnitCost: latest?.unitCost ?? null,
    lastSupplier: latest?.supplier ?? null,
    lastDate: latest?.orderDate ?? null,
    minUnitCost: costs.length ? Math.min(...costs) : null,
    maxUnitCost: costs.length ? Math.max(...costs) : null,
    poCount: new Set(received.map((l) => l.poId)).size,
    onOrderQty: lines.filter((l) => l.status === "ordered").reduce((s, l) => s + l.qty, 0),
  };
}

/**
 * Purchase history per piece: one "received" row per receipt line, at its landed cost and dated when it
 * arrived, plus one "ordered" row for pieces paid for but still on the way (not averaged).
 */
async function purchaseLines(where) {
  const lines = await prisma.purchaseOrderLine.findMany({
    // where goes last: its variantId must narrow the "linked lines only" filter, not be replaced by it.
    where: { variantId: { not: null }, purchaseOrder: { status: { not: "cancelled" } }, ...where },
    select: {
      variantId: true,
      qty: true,
      unitCost: true,
      purchaseOrder: { select: { id: true, poNumber: true, supplier: true, orderDate: true } },
      receiptLines: { orderBy: { id: "asc" }, select: { qty: true, landedUnitCost: true, receipt: { select: { id: true, receivedOn: true } } } },
    },
  });
  const rows = [];
  for (const l of lines) {
    const po = l.purchaseOrder;
    const base = { variantId: l.variantId, goodsCost: l.unitCost.toNumber(), poId: po.id, poNumber: po.poNumber, supplier: po.supplier };
    let received = 0;
    for (const rl of l.receiptLines) {
      received += rl.qty;
      rows.push({ ...base, qty: rl.qty, unitCost: rl.landedUnitCost.toNumber(), orderDate: rl.receipt.receivedOn.toISOString().slice(0, 10), receiptId: rl.receipt.id, status: "received" });
    }
    if (l.qty > received) rows.push({ ...base, qty: l.qty - received, unitCost: base.goodsCost, orderDate: po.orderDate.toISOString().slice(0, 10), status: "ordered" });
  }
  return rows;
}

adminCostingRouter.get("/", async (_req, res) => {
  const [variants, lines, costs, startedAt] = await Promise.all([
    prisma.productVariant.findMany({
      select: { id: true, sku: true, variationName: true, price: true, specialPrice: true, product: { select: { name: true, productType: true } } },
      orderBy: [{ productId: "asc" }, { id: "asc" }],
    }),
    purchaseLines({}),
    itemCosts(),
    costingStartedAt(),
  ]);
  const byVariant = new Map();
  for (const l of lines) byVariant.set(l.variantId, [...(byVariant.get(l.variantId) ?? []), l]);
  res.json({
    startedAt,
    items: variants.map((v) => {
      const s = summarize(byVariant.get(v.id) ?? []);
      const c = costs.get(v.id);
      return {
        variantId: v.id,
        sku: v.sku,
        variantName: v.variationName,
        productName: v.product.name,
        digital: v.product.productType === "digital",
        price: num(v.price),
        specialPrice: num(v.specialPrice),
        avgUnitCost: s.avgUnitCost,
        receivedQty: s.receivedQty,
        costQty: c?.qty ?? 0,
        movingAvg: c?.avgCost ?? null,
        stockValue: c?.value ?? null,
      };
    }),
  });
});

adminCostingRouter.get("/:variantId", async (req, res) => {
  const variantId = Number(req.params.variantId);
  const variant = Number.isInteger(variantId)
    ? await prisma.productVariant.findUnique({
        where: { id: variantId },
        select: { id: true, sku: true, variationName: true, price: true, specialPrice: true, product: { select: { id: true, name: true } } },
      })
    : null;
  if (!variant) {
    res.status(404).json({ error: "Item not found" });
    return;
  }
  const [purchases, costs, ledger, startedAt] = await Promise.all([purchaseLines({ variantId }), itemCosts(), costLedger(variantId), costingStartedAt()]);
  const lines = purchases.sort((a, b) => b.orderDate.localeCompare(a.orderDate) || b.poId - a.poId);
  const c = costs.get(variantId);
  res.json({
    costing: { startedAt, qty: c?.qty ?? 0, avgCost: c?.avgCost ?? null, value: c?.value ?? null },
    ledger,
    variant: {
      variantId: variant.id,
      productId: variant.product.id,
      productName: variant.product.name,
      variantName: variant.variationName,
      sku: variant.sku,
      price: num(variant.price),
      specialPrice: num(variant.specialPrice),
    },
    summary: summarize(lines),
    history: lines.map(({ variantId: _v, ...l }) => l),
  });
});

// ---------------------------------------------------------------------------
// Cost ledger of one item, newest first, with what each movement came from.

const LEDGER_LIMIT = 200;

async function costLedger(variantId) {
  const rows = await prisma.costMovement.findMany({ where: { variantId }, orderBy: { id: "desc" }, take: LEDGER_LIMIT });
  const ids = (source) => [...new Set(rows.filter((r) => r.source === source && r.sourceId != null).map((r) => r.sourceId))];
  const [orders, mOrders, docs, pos] = await Promise.all([
    prisma.order.findMany({ where: { id: { in: ids("website") } }, select: { id: true, orderNo: true } }),
    prisma.marketplaceOrder.findMany({ where: { id: { in: ids("marketplace") } }, select: { id: true, platform: true, orderNo: true } }),
    prisma.document.findMany({ where: { id: { in: ids("b2b") } }, select: { id: true, docNo: true } }),
    prisma.purchaseReceipt.findMany({ where: { id: { in: ids("purchase") } }, select: { id: true, purchaseOrder: { select: { poNumber: true } } } }),
  ]);
  const refs = {
    website: new Map(orders.map((o) => [o.id, o.orderNo])),
    marketplace: new Map(mOrders.map((o) => [o.id, `${o.platform} ${o.orderNo}`])),
    b2b: new Map(docs.map((d) => [d.id, d.docNo])),
    purchase: new Map(pos.map((r) => [r.id, r.purchaseOrder.poNumber])),
  };
  return rows.map((r) => ({
    id: r.id,
    at: r.createdAt,
    source: r.source,
    ref: refs[r.source]?.get(r.sourceId) ?? null,
    qty: r.qty,
    unitCost: num(r.unitCost),
    qtyAfter: r.qtyAfter,
    avgAfter: num(r.avgAfter),
    note: r.note,
  }));
}

// ---------------------------------------------------------------------------
// Opening cost sheet: one row per physical item, pre-filled with the costing quantity (or BigSeller's
// quantity before costing starts) and the current average (or the last purchase cost). Fill the unit
// costs, from the Google Sheet or by hand, and upload it: the first upload starts costing. A sheet
// with just SKU and Unit cost columns works too; blank quantities keep the pre-filled number.

const SHEET = "Opening costs";
const COLUMNS = {
  sku: ["sku"],
  qty: ["qty on hand", "qty", "quantity", "on hand", "stock"],
  cost: ["unit cost (rm)", "unit cost", "cost (rm)", "cost", "average cost", "avg cost"],
};
const MAX_COST = 1_000_000;
const MAX_QTY = 10_000_000;

async function sheetItems() {
  const [variants, lines, costs, startedAt] = await Promise.all([
    prisma.productVariant.findMany({
      where: { product: { productType: "physical" } },
      select: { id: true, sku: true, variationName: true, inventory: { select: { available: true } }, product: { select: { name: true } } },
      orderBy: [{ productId: "asc" }, { id: "asc" }],
    }),
    purchaseLines({}),
    itemCosts(),
    costingStartedAt(),
  ]);
  const lastCost = new Map();
  for (const l of lines.filter((x) => x.status === "received").sort((a, b) => a.orderDate.localeCompare(b.orderDate) || a.poId - b.poId)) lastCost.set(l.variantId, l.unitCost);
  return {
    startedAt,
    items: variants.map((v) => {
      const c = costs.get(v.id);
      const bigseller = v.inventory?.available ?? null;
      return {
        variantId: v.id,
        sku: v.sku,
        name: `${v.product.name}${v.variationName ? ` — ${v.variationName}` : ""}`,
        bigseller,
        lastCost: lastCost.get(v.id) ?? null,
        qty: c?.qty ?? 0,
        avgCost: c?.avgCost ?? null,
        // What the sheet suggests when its quantity is left blank.
        defaultQty: startedAt ? (c?.qty ?? 0) : Math.max(0, bigseller ?? 0),
      };
    }),
  };
}

adminCostingRouter.get("/opening/export", async (_req, res) => {
  const { items } = await sheetItems();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(SHEET, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { header: "SKU", key: "sku", width: 22 },
    { header: "Product", key: "name", width: 50 },
    { header: "BigSeller qty", key: "bigseller", width: 14 },
    { header: "Last purchase cost (RM)", key: "lastCost", width: 22 },
    { header: "Qty on hand", key: "qty", width: 13 },
    { header: "Unit cost (RM)", key: "cost", width: 15 },
  ];
  for (const i of items) ws.addRow({ sku: i.sku, name: i.name, bigseller: i.bigseller, lastCost: i.lastCost, qty: i.defaultQty, cost: i.avgCost ?? i.lastCost });
  ws.getRow(1).font = { bold: true };
  for (const key of ["qty", "cost"]) ws.getColumn(key).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF7E0" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
  ws.getColumn("cost").numFmt = "0.0000";
  ws.getColumn("lastCost").numFmt = "0.0000";
  const date = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="wyr-opening-costs-${date}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});

function cellValue(cell) {
  const v = cell.value;
  if (v == null) return "";
  if (typeof v === "object") {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return v.result == null || typeof v.result === "object" ? "" : String(v.result);
    if ("text" in v) return String(v.text ?? "");
    return "";
  }
  return String(v);
}

/** Parses a number the way people type it in a sheet: "1,200", "RM 1.35". */
function sheetNumber(text) {
  const t = String(text).replace(/^\s*RM\s*/i, "").replace(/,/g, "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/** Works out what an uploaded sheet would change. Nothing is written here. */
async function planOpening(buffer) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    return { fatal: "This isn't an Excel (.xlsx) file. In Google Sheets use File › Download › Microsoft Excel, then upload that." };
  }
  const ws = wb.getWorksheet(SHEET) ?? wb.worksheets[0];
  if (!ws) return { fatal: "The file has no sheets." };
  const col = {};
  ws.getRow(1).eachCell((cell, n) => {
    const h = cellValue(cell).trim().toLowerCase();
    for (const [key, names] of Object.entries(COLUMNS)) if (col[key] == null && names.includes(h)) col[key] = n;
  });
  if (col.sku == null || col.cost == null) return { fatal: 'The first row needs a "SKU" column and a "Unit cost (RM)" column.' };

  const { startedAt, items } = await sheetItems();
  const bySku = new Map(items.map((i) => [i.sku.toLowerCase(), i]));
  const errors = [];
  const rows = [];
  const missingCost = [];
  const seen = new Map();
  ws.eachRow((row, rowNo) => {
    if (rowNo === 1) return;
    const sku = cellValue(row.getCell(col.sku)).trim();
    const qtyText = col.qty == null ? "" : cellValue(row.getCell(col.qty));
    const costText = cellValue(row.getCell(col.cost));
    if (!sku && !qtyText.trim() && !costText.trim()) return;
    const at = (message) => errors.push({ row: rowNo, sku, message });
    if (!sku) return at("SKU is empty");
    const item = bySku.get(sku.toLowerCase());
    if (!item) return at("No physical product has this SKU");
    if (seen.has(item.variantId)) return at(`Same SKU as row ${seen.get(item.variantId)}`);
    seen.set(item.variantId, rowNo);
    const cost = sheetNumber(costText);
    const qtyIn = sheetNumber(qtyText);
    if (Number.isNaN(cost) || (cost != null && (cost < 0 || cost >= MAX_COST))) return at("Unit cost must be an amount in RM, 0 or more");
    if (Number.isNaN(qtyIn) || (qtyIn != null && (!Number.isInteger(qtyIn) || qtyIn < 0 || qtyIn > MAX_QTY))) return at("Qty on hand must be a whole number, 0 or more");
    if (cost == null) return void missingCost.push({ sku: item.sku, name: item.name });
    rows.push({ item, qty: qtyIn ?? item.defaultQty, unitCost: Math.round(cost * 10000) / 10000 });
  });

  const changes = rows
    .filter((r) => r.qty !== r.item.qty || r.unitCost !== r.item.avgCost)
    .map((r) => ({ variantId: r.item.variantId, sku: r.item.sku, name: r.item.name, qtyFrom: r.item.qty, qtyTo: r.qty, costFrom: r.item.avgCost, costTo: r.unitCost, bigseller: r.item.bigseller }));
  const notInSheet = items.filter((i) => !seen.has(i.variantId) && i.avgCost == null).map((i) => ({ sku: i.sku, name: i.name }));
  return { startedAt, errors, changes, unchanged: rows.length - changes.length, missingCost, notInSheet };
}

adminCostingRouter.post("/opening/import", express.raw({ type: () => true, limit: "20mb" }), async (req, res, next) => {
  try {
    if (!req.body?.length) {
      res.status(400).json({ error: "No file received" });
      return;
    }
    const plan = await planOpening(req.body);
    if (plan.fatal) {
      res.status(400).json({ error: plan.fatal });
      return;
    }
    const apply = req.query.apply === "1";
    if (apply && plan.errors.length) {
      res.status(400).json({ error: "Fix the problems in the sheet first; nothing was saved.", ...plan });
      return;
    }
    let startedAt = plan.startedAt;
    if (apply && plan.changes.length) {
      ({ startedAt } = await prisma.$transaction(
        (tx) =>
          setOpeningCosts(
            tx,
            plan.changes.map((c) => ({ variantId: c.variantId, qty: c.qtyTo, unitCost: c.costTo })),
            plan.startedAt ? "cost sheet upload" : "opening cost sheet",
          ),
        { timeout: 120_000 },
      ));
    }
    res.json({ applied: apply, ...plan, startedAt, errors: plan.errors.slice(0, 200), errorCount: plan.errors.length });
  } catch (err) {
    next(err);
  }
});
