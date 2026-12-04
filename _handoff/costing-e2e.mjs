// End-to-end check of the costing module (phase 1 ledger, phase 2 paid purchases and receipts) against a
// throwaway LOCAL MySQL. It deletes every row in the tables it uses, so it refuses any other database.
//
// Usage, from the repo root, with a disposable MySQL on 127.0.0.1 and all migrations applied:
//   DB_HOST=127.0.0.1 DB_PORT=3317 DB_USER=root DB_PASSWORD=... DB_NAME=wyr_test NODE_ENV=development \
//   ADMIN_USERNAME=tester ADMIN_PASSWORD=... SESSION_SECRET=... SYNC_API_KEY=<24+ chars> \
//   node _handoff/costing-e2e.mjs
if (process.env.DB_HOST !== "127.0.0.1" || process.env.DB_NAME !== "wyr_test") throw new Error("Refusing: DB_HOST must be 127.0.0.1 and DB_NAME wyr_test (this script wipes tables).");

const SRC = new URL("../server/src/", import.meta.url).href;
await import(`${SRC}env.js`);
const { prisma } = await import(`${SRC}db.js`);
const { loadSettings } = await import(`${SRC}settings.js`);
const { createApp } = await import(`${SRC}app.js`);
const costing = await import(`${SRC}costing.js`);
const { createRequire } = await import("node:module");
const ExcelJS = createRequire(new URL("../server/package.json", import.meta.url))("exceljs");

let failures = 0;
const check = (ok, label, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${extra ? `  ${extra}` : ""}`);
};
const near = (a, b, tol = 0.00005) => a != null && b != null && Math.abs(a - b) <= tol;

for (const t of [
  "cost_movements", "item_costs", "stock_movements", "marketplace_order_items", "marketplace_orders", "platform_skus",
  "document_lines", "documents", "clients", "order_items", "payments", "orders",
  "purchase_receipt_costs", "purchase_receipt_lines", "purchase_receipts", "purchase_order_lines", "purchase_orders", "variant_fee_rates",
  "fee_report_presets", "fee_report_imports", "expenses", "sync_runs", "fee_rate_versions",
  "inventory", "product_variants", "products", "stores", "settings",
]) {
  await prisma.$executeRawUnsafe(`DELETE FROM \`${t}\``);
}
await loadSettings();

const store = await prisma.store.create({ data: { name: "Test" } });
const pA = await prisma.product.create({ data: { storeId: store.id, name: "NTAG215 sticker", variants: { create: [{ sku: "A-1" }, { sku: "B-1" }] } }, include: { variants: true } });
const pD = await prisma.product.create({ data: { storeId: store.id, name: "Clone service", productType: "digital", variants: { create: [{ sku: "D-1" }] } }, include: { variants: true } });
const A = pA.variants.find((v) => v.sku === "A-1").id;
const B = pA.variants.find((v) => v.sku === "B-1").id;
const D = pD.variants[0].id;
await prisma.inventory.createMany({ data: [{ variantId: A, available: 120 }, { variantId: B, available: 50 }] });
await prisma.platformSku.create({ data: { platform: "shopee", platformSku: "A-PACK10", variantId: A, packQty: 10, matchMethod: "manual" } });

const server = createApp().listen(0);
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}`;
let cookie = "";
async function api(path, { method = "GET", body, raw, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(cookie && { cookie }), ...(body && { "content-type": "application/json" }), ...(raw && { "content-type": "application/octet-stream" }), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}
const sync = (orders) => api("/api/sync/orders", { method: "POST", body: { orders }, headers: { authorization: `Bearer ${process.env.SYNC_API_KEY}` } });
const state = async (id) => {
  const r = await prisma.itemCost.findUnique({ where: { variantId: id } });
  return r ? { qty: r.qty, avg: r.avgCost == null ? null : Number(r.avgCost) } : null;
};
const moves = (where = {}) => prisma.costMovement.findMany({ where, orderBy: { id: "asc" } });
const websiteStock = async (id) => (await prisma.inventory.findUnique({ where: { variantId: id } })).available;
const today = new Date().toISOString().slice(0, 10);

check((await api("/api/auth/login", { method: "POST", body: { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD } })).status === 200, "admin login");

// --- Before costing starts -------------------------------------------------------------------------
let r = await sync([{ platform: "shopee", orderNo: "PRE-1", status: "completed", items: [{ sku: "A-1", qty: 5 }] }]);
check(r.data.summary?.created === 1, "order before start is saved");
r = await api("/api/admin/purchasing", { method: "POST", body: { supplier: "Early", orderDate: today, lines: [{ variantId: A, description: "A", qty: 10, unitPrice: 0.9 }], receive: { receivedOn: today } } });
check(r.status === 201 && r.data.status === "received" && r.data.poNumber.startsWith("P-"), "purchase recorded and received before start", r.data.poNumber);
check((await moves()).length === 0, "nothing costed before costing starts");
check((await websiteStock(A)) === 120, "order push and receiving never change website stock");

// --- Opening cost sheet --------------------------------------------------------------------------
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet("Sheet1");
ws.addRow(["SKU", "Unit cost", "Qty"]);
ws.addRow(["A-1", "RM 1.00", "100"]);
ws.addRow(["B-1", "", ""]);
ws.addRow(["NOPE", "1", "1"]);
r = await api("/api/admin/costing/opening/import", { method: "POST", raw: Buffer.from(await wb.xlsx.writeBuffer()) });
check(r.status === 200 && r.data.errorCount === 1 && r.data.errors[0].sku === "NOPE", "preview flags unknown SKU");
r = await api("/api/admin/costing/opening/import?apply=1", { method: "POST", raw: Buffer.from(await wb.xlsx.writeBuffer()) });
check(r.status === 400 && (await moves()).length === 0, "apply refuses a sheet with errors");
ws.spliceRows(4, 1);
const good = Buffer.from(await wb.xlsx.writeBuffer());
r = await api("/api/admin/costing/opening/import", { method: "POST", raw: good });
check(r.data.changes?.length === 1 && r.data.missingCost?.[0]?.sku === "B-1" && !r.data.startedAt, "preview: 1 change, B-1 has no cost");
r = await api("/api/admin/costing/opening/import?apply=1", { method: "POST", raw: good });
check(r.status === 200 && r.data.applied && r.data.startedAt, "opening sheet starts costing");
// Order times are stored to the whole second, so the start must be too, or a sale in the same second as
// the upload (saved as hh:mm:ss.000) counts as before costing started and is never costed.
const startRow = await prisma.setting.findUnique({ where: { key: "_costing_started_at" } });
const startMs = Date.parse(startRow.value);
check(startMs % 1000 === 0, "costing start saved to the whole second", startRow.value);
await prisma.setting.update({ where: { key: "_costing_started_at" }, data: { value: new Date(startMs + 750).toISOString() } });
check((await costing.costingStartedAt()).getTime() === startMs, "a start saved with milliseconds is read rounded down");
await prisma.setting.update({ where: { key: "_costing_started_at" }, data: { value: startRow.value } });
check(JSON.stringify(await state(A)) === JSON.stringify({ qty: 100, avg: 1 }), "A opening 100 @ 1.00");
check((await api("/api/admin/costing/opening/export")).status === 200, "cost sheet downloads");

// --- Phase 2: a paid purchase in CNY, received in two deliveries ------------------------------------
r = await api("/api/admin/purchasing", { method: "POST", body: { supplier: "Shenzhen RFID", orderDate: today, currency: "CNY", lines: [{ variantId: A, description: "A", qty: 5000, unitPrice: 2 }] } });
check(r.status === 400 && r.data.fields?.exchangeRate, "foreign currency needs the rate paid");
r = await api("/api/admin/purchasing", {
  method: "POST",
  body: {
    supplier: "Shenzhen RFID",
    orderDate: today,
    currency: "cny",
    exchangeRate: 0.65,
    paymentRef: "1688-123",
    lines: [
      { variantId: A, description: "NTAG215 25mm", qty: 5000, unitPrice: 2 },
      { variantId: B, description: "Wristband", qty: 1000, unitPrice: 4 },
      { variantId: null, description: "Sample cards (custom)", qty: 400, unitPrice: 16 },
    ],
  },
});
check(r.status === 201 && r.data.status === "paid" && r.data.currency === "CNY", "purchase recorded as paid, on the way");
const po = r.data;
check(po.totalPaid === 20400 && po.total === 13260 && near(po.lines[0].unitCost, 1.3) && near(po.lines[1].unitCost, 2.6), "CNY 20,400 = RM 13,260 at 0.65", JSON.stringify({ totalPaid: po.totalPaid, total: po.total }));
check((await moves({ source: "purchase" })).length === 0, "paying doesn't cost anything until goods arrive");

const [lA, lB, lC] = po.lines;
r = await api(`/api/admin/purchasing/${po.id}/receipts`, {
  method: "POST",
  body: {
    receivedOn: today,
    note: "Shipment 1",
    lines: [{ lineId: lA.id, qty: 5000 }, { lineId: lB.id, qty: 600 }, { lineId: lC.id, qty: 0 }],
    costs: [{ label: "Sea freight", amount: 498.4 }, { label: "Import duty", amount: 127.44 }, { label: "Bank charges", amount: 14 }, { label: "", amount: "" }],
  },
});
check(r.status === 201 && r.data.status === "partly_received", "first delivery: partly received", r.status === 201 ? "" : JSON.stringify(r.data));
const rc1 = r.data.receipts[0];
const landed = Object.fromEntries(rc1.lines.map((l) => [l.lineId, l.landedUnitCost]));
check(rc1.extraTotal === 639.84 && near(landed[lA.id], 1.4032) && near(landed[lB.id], 2.8064), "freight spread by value: A 1.4032, B 2.8064 landed", JSON.stringify(landed));
let s = await state(A);
check(s.qty === 5100 && near(s.avg, 1.3953), "A 100 @ 1.00 + 5000 @ 1.4032 = 5100 @ 1.3953", JSON.stringify(s));
check(JSON.stringify(await state(B)) === JSON.stringify({ qty: 600, avg: 2.8064 }), "B starts at its landed cost");
check((await websiteStock(A)) === 120, "receiving still never changes website stock");

r = await api(`/api/admin/purchasing/${po.id}/receipts`, { method: "POST", body: { receivedOn: today, lines: [{ lineId: lB.id, qty: 401 }] } });
check(r.status === 400 && /400/.test(r.data.fields?.["lines.0.qty"] ?? ""), "can't receive more than is still to come", JSON.stringify(r.data.fields));
r = await api(`/api/admin/purchasing/${po.id}/receipts`, { method: "POST", body: { receivedOn: today, lines: [{ lineId: lB.id, qty: 0 }] } });
check(r.status === 400 && r.data.fields?.lines, "a receipt needs at least one piece");
check((await api(`/api/admin/purchasing/${po.id}`, { method: "PUT", body: { supplier: "X", orderDate: today, lines: [{ description: "x", qty: 1, unitPrice: 1 }] } })).status === 409, "can't edit once goods arrived");
check((await api(`/api/admin/purchasing/${po.id}/cancel`, { method: "POST" })).status === 409, "can't cancel once goods arrived");
check((await api(`/api/admin/purchasing/${po.id}`, { method: "DELETE" })).status === 409, "can't delete once goods arrived");

// Undo the first delivery: A back to (about) its opening cost, status back to paid
r = await api(`/api/admin/purchasing/${po.id}/receipts/${rc1.id}`, { method: "DELETE" });
check(r.status === 200 && r.data.status === "paid" && r.data.receipts.length === 0, "undo receipt: back to paid");
s = await state(A);
check(s.qty === 100 && near(s.avg, 1, 0.001), "A back to 100 @ 1.00 (to the 4-decimal rounding)", JSON.stringify(s));
check((await state(B)).qty === 0, "B back to 0");

// Second try: all of A and B, then the rest
r = await api(`/api/admin/purchasing/${po.id}/receipts`, { method: "POST", body: { receivedOn: today, lines: [{ lineId: lA.id, qty: 5000 }, { lineId: lB.id, qty: 600 }], costs: [{ label: "Sea freight", amount: 639.84 }] } });
check(r.status === 201 && (await state(A)).qty === 5100, "received again after undo");
r = await api(`/api/admin/purchasing/${po.id}/receipts`, { method: "POST", body: { receivedOn: today, lines: [{ lineId: lB.id, qty: 400 }, { lineId: lC.id, qty: 400 }], costs: [{ label: "Air freight", amount: 100 }] } });
check(r.status === 201 && r.data.status === "received" && r.data.receivedAt && r.data.receivedQty === 6400, "second delivery completes it");
const rc3 = r.data.receipts.at(-1);
const goods3 = 400 * 2.6 + 400 * 10.4;
check(near(rc3.lines.find((l) => l.lineId === lB.id).landedUnitCost, Math.round(2.6 * (1 + 100 / goods3) * 10000) / 10000), "custom line carries its share of freight");
s = await state(B);
check(s.qty === 1000 && near(s.avg, (600 * 2.8064 + 400 * Math.round(2.6 * (1 + 100 / goods3) * 10000) / 10000) / 1000, 0.0001), "B averages its two deliveries", JSON.stringify(s));
check((await api(`/api/admin/purchasing/${po.id}/receipts`, { method: "POST", body: { receivedOn: today, lines: [{ lineId: lA.id, qty: 1 }] } })).status === 409, "nothing to receive once complete");

// MYR purchase received at once with freight
r = await api("/api/admin/purchasing", { method: "POST", body: { supplier: "Local", orderDate: today, lines: [{ variantId: A, description: "A", qty: 100, unitPrice: 1.5 }], receive: { receivedOn: today, costs: [{ label: "Courier", amount: 10 }] } } });
check(r.status === 201 && r.data.status === "received" && near(r.data.receipts[0].lines[0].landedUnitCost, 1.6), "MYR purchase received at once: 1.50 + RM 10 / 100 = 1.60 landed");
const ledgerRef = (await api(`/api/admin/costing/${A}`)).data.ledger?.find((m) => m.source === "purchase");
check(ledgerRef?.ref === r.data.poNumber, "cost history names the purchase", ledgerRef?.ref);

// Cancel and delete when nothing arrived
r = await api("/api/admin/purchasing", { method: "POST", body: { supplier: "Refunded", orderDate: today, lines: [{ variantId: A, description: "A", qty: 5, unitPrice: 1 }] } });
check((await api(`/api/admin/purchasing/${r.data.id}/cancel`, { method: "POST" })).data.status === "cancelled", "cancel a purchase with nothing received");
check((await api(`/api/admin/purchasing/${r.data.id}/receipts`, { method: "POST", body: { receivedOn: today, lines: [{ lineId: r.data.lines[0].id, qty: 1 }] } })).status === 409, "cancelled purchase can't be received");
r = await api("/api/admin/purchasing", { method: "POST", body: { supplier: "Typo", orderDate: today, lines: [{ variantId: A, description: "A", qty: 5, unitPrice: 1 }] } });
check((await api(`/api/admin/purchasing/${r.data.id}`, { method: "PUT", body: { supplier: "Typo fixed", orderDate: today, currency: "USD", exchangeRate: 4.5, lines: [{ variantId: A, description: "A", qty: 6, unitPrice: 1 }] } })).data.total === 27, "edit a paid purchase: USD 6 at 4.5 = RM 27");
check((await api(`/api/admin/purchasing/${r.data.id}`, { method: "DELETE" })).status === 200, "delete a purchase with nothing received");

// Costing page purchase history: landed rows and on-the-way rows
r = await api("/api/admin/purchasing", { method: "POST", body: { supplier: "Pending", orderDate: today, lines: [{ variantId: A, description: "A", qty: 50, unitPrice: 9 }] } });
r = await api(`/api/admin/costing/${A}`);
const hist = r.data.history ?? [];
check(hist.some((h) => h.status === "received" && near(h.unitCost, 1.4032)) && hist.some((h) => h.status === "ordered" && h.qty === 50), "history: landed receipts and paid-but-on-the-way", JSON.stringify(r.data.summary));
check(r.data.summary.onOrderQty === 50, "50 pieces paid, on the way");
check(r.data.summary.receivedQty === 5110 && r.data.summary.maxUnitCost < 2, "item history shows only that item's purchases (10 + 5000 + 100 pieces)", JSON.stringify({ received: r.data.summary.receivedQty, max: r.data.summary.maxUnitCost }));

// --- Sales on every channel (phase 1) ---------------------------------------------------------------
const avgBefore = (await state(A)).avg;
const mo = { platform: "shopee", orderNo: "MO-1", status: "paid", orderedAt: new Date().toISOString(), items: [{ sku: "A-PACK10", qty: 3, unitPrice: 25 }, { sku: "B-1", qty: 5 }, { sku: "D-1", qty: 1 }] };
const qtyA = (await state(A)).qty;
r = await sync([mo]);
check(r.data.summary?.created === 1 && (await state(A)).qty === qtyA - 30, "pack of 10 ×3 costs 30 pieces");
check(near(Number((await moves({ variantId: A, source: "marketplace" }))[0].unitCost), avgBefore), "sale at the average of the moment");
r = await sync([mo]);
check(r.data.summary?.unchanged === 1 && (await moves({ source: "marketplace" })).length === 2, "re-push costs nothing twice");
await Promise.all([sync([{ ...mo, status: "shipped" }]), sync([{ ...mo, status: "shipped" }])]);
check((await moves({ source: "marketplace" })).length === 2, "two pushes at once still cost once");
await sync([{ ...mo, status: "returned" }]);
check((await state(A)).qty === qtyA, "return puts the pieces back");

const wo = await prisma.order.create({ data: { orderNo: "W-1", status: "paid", paidAt: new Date(), items: { create: [{ variantId: A, qty: 10, unitPrice: 2 }, { variantId: D, qty: 1, unitPrice: 9 }] } } });
await prisma.order.create({ data: { orderNo: "W-2", status: "completed", paidAt: new Date(), items: { create: [{ variantId: A, qty: 5, unitPrice: 2 }] } } });
await prisma.order.create({ data: { orderNo: "W-OLD", status: "completed", paidAt: new Date(Date.now() - 86_400_000), items: { create: [{ variantId: A, qty: 7, unitPrice: 2 }] } } });
await costing.costWebsiteOrder(wo.id);
await costing.costWebsiteOrder(wo.id);
check((await state(A)).qty === qtyA - 10, "website order costed once");
check((await costing.reconcileWebsiteCosts()) === 1 && (await state(A)).qty === qtyA - 15, "reconcile costs the missed order, ignores ones before start");

const doc = await prisma.document.create({ data: { type: "delivery_order", year: 2026, seq: 1, docNo: "DO-2026-001", status: "draft", docDate: new Date(today), billToName: "Acme", lines: { create: [{ variantId: A, description: "A", qty: 20, unitPrice: 0 }] } } });
check((await api(`/api/admin/documents/${doc.id}/issue`, { method: "POST" })).status === 200 && (await state(A)).qty === qtyA - 35, "issued DO costs 20");
check((await api(`/api/admin/documents/${doc.id}/void`, { method: "POST" })).status === 200 && (await state(A)).qty === qtyA - 15, "void DO puts them back");

await sync([{ platform: "lazada", orderNo: "LZ-1", status: "completed", orderedAt: new Date().toISOString(), items: [{ sku: "LZ-A-5PK", qty: 2 }] }]);
r = await api("/api/admin/inventory/mappings", { method: "POST", body: { platform: "lazada", platformSku: "LZ-A-5PK", variantId: A, packQty: 5 } });
check(r.status === 201 && (await state(A)).qty === qtyA - 25, "mapping an unknown SKU later costs its orders");

r = await api("/api/admin/inventory");
const inv = r.data.items?.find((i) => i.variantId === A);
check(inv?.costQty === qtyA - 25 && inv.available === 120, "inventory: costing beside untouched website stock");

// --- Phase 3: marketplace money ---------------------------------------------------------------------
const listOrders = (params = {}) => api(`/api/admin/marketplace/orders?${new URLSearchParams(params)}`);
const orderIn = async (orderNo, params = {}) => (await listOrders({ q: orderNo, ...params })).data.orders?.find((o) => o.orderNo === orderNo);
const ledgerCost = async (orderNo) => {
  const id = (await prisma.marketplaceOrder.findFirst({ where: { orderNo } })).id;
  return Math.round((await moves({ source: "marketplace", sourceId: id })).reduce((s, m) => s - m.qty * Number(m.unitCost ?? 0), 0) * 100) / 100;
};

const feeOrder = { platform: "shopee", orderNo: "FEE-1", status: "completed", orderedAt: new Date().toISOString(), total: 40, items: [{ sku: "A-1", qty: 2, unitPrice: 10 }, { sku: "B-1", qty: 1, unitPrice: 20 }] };
await sync([feeOrder]);
let o = await orderIn("FEE-1");
// No percentage rates entered yet: the estimate is only the default RM 1 fulfillment fee per order, and the
// order is still flagged as missing rates (the fixed fee alone doesn't count as rates being set).
check(o?.fees.source === "estimate" && o.fees.total === 1 && o.fees.parts.other === 1 && o.fees.parts.commission === 0 && o.fees.ratesMissing, "no rates set: only the RM 1 fulfillment fee, flagged", JSON.stringify(o?.fees.parts));
check((await api("/api/admin/settings")).data.filter((s) => /^fee_(shopee|lazada|tiktok)_per_order$/.test(s.key)).every((s) => s.defaultValue === 1 && s.value === 1), "fixed fee per order defaults to RM 1 on all three platforms");

r = await api("/api/admin/settings", { method: "PUT", body: { values: { fee_shopee_commission_pct: "150" } } });
check(r.status === 400 && r.data.fields?.fee_shopee_commission_pct, "a fee rate over 100% is refused");
r = await api("/api/admin/settings", { method: "PUT", body: { values: { fee_shopee_commission_pct: "10", fee_shopee_transaction_pct: "2", fee_shopee_service_pct: "3", fee_shopee_per_order: "1" } } });
check(r.status === 200, "Shopee default rates saved in Settings");
o = await orderIn("FEE-1");
// 10% of 40 + 2% of 40 + 3% of 40 + RM 1 = 7.00
check(o.fees.total === 7 && o.fees.parts.commission === 4 && o.fees.parts.transaction === 0.8 && o.fees.parts.service === 1.2 && o.fees.parts.other === 1, "estimate from the platform defaults: RM 7.00", JSON.stringify(o.fees.parts));

const fwb = new ExcelJS.Workbook();
const fws = fwb.addWorksheet("Fee rates");
fws.addRow(["SKU", "Product", "Shopee commission %", "Lazada commission %"]);
fws.addRow(["A-1", "", "12.5", ""]);
fws.addRow(["B-1", "", "", "8%"]);
fws.addRow(["NOPE", "", "5", ""]);
fws.addRow(["D-1", "", "120", ""]);
r = await api("/api/admin/marketplace/fee-rates/import", { method: "POST", raw: Buffer.from(await fwb.xlsx.writeBuffer()) });
check(r.data.errorCount === 2 && r.data.errors.some((e) => e.sku === "NOPE") && r.data.errors.some((e) => e.sku === "D-1"), "fee sheet preview flags unknown SKU and 120%");
const fwb2 = new ExcelJS.Workbook();
const fws2 = fwb2.addWorksheet("Fee rates");
fws2.addRow(["SKU", "Product", "Shopee commission %", "Lazada commission %"]);
fws2.addRow(["A-1", "", "12.5", ""]);
fws2.addRow(["B-1", "", "", "8%"]);
const feeSheet = Buffer.from(await fwb2.xlsx.writeBuffer());
r = await api("/api/admin/marketplace/fee-rates/import?apply=1", { method: "POST", raw: feeSheet });
check(r.status === 200 && r.data.applied && r.data.changes.length === 2, "fee sheet saves 2 product rates", JSON.stringify({ status: r.status, error: r.data.error, errors: r.data.errors, changes: r.data.changes?.map((c) => [c.sku, c.platform, c.to]) }));
o = await orderIn("FEE-1");
// A: 20 × 12.5% = 2.50, B: 20 × 10% default = 2.00 -> commission 4.50, total 7.50
check(o.fees.parts.commission === 4.5 && o.fees.total === 7.5, "product's own rate beats the default: RM 7.50", JSON.stringify(o.fees.parts));
const cost1 = await ledgerCost("FEE-1");
check(o.revenue === 40 && o.cost === cost1 && o.profit === Math.round((40 - cost1 - 7.5) * 100) / 100, "profit = sales − cost from the ledger − fees", JSON.stringify({ revenue: o.revenue, cost: o.cost, profit: o.profit }));
check(o.margin === Math.round((o.profit / 40) * 10000) / 100 && o.marginBeforeFees === Math.round(((40 - cost1) / 40) * 10000) / 100, "margin shown after and before fees");
check((await api("/api/admin/marketplace/fee-rates/export")).status === 200, "fee rates sheet downloads");
r = await api("/api/admin/marketplace/fee-rates");
check(r.data.ownRates?.shopee === 1 && r.data.ownRates?.lazada === 1 && r.data.defaults?.shopee.perOrder === 1, "fee rates summary");

await sync([{ ...feeOrder, fees: { commission: 3, transaction: 0.84, service: 1.2, affiliate: 2, shipping: 0, sellerVoucher: 1, other: -0.5 }, payout: 31.46 }]);
o = await orderIn("FEE-1");
check(o.fees.source === "sync" && o.fees.total === 7.54 && o.fees.parts.affiliate === 2 && o.payout === 31.46, "real fees from the push replace the estimate", JSON.stringify(o.fees));

await sync([{ ...feeOrder, status: "returned" }]);
o = await orderIn("FEE-1");
check(o.revenue === 0 && o.cost === 0 && o.reversed && o.profit === -7.54, "returned: sales and cost reversed to 0, real fees remain as a loss", JSON.stringify({ revenue: o.revenue, cost: o.cost, profit: o.profit }));
await sync([{ platform: "shopee", orderNo: "CAN-1", status: "cancelled", orderedAt: new Date().toISOString(), items: [{ sku: "A-1", qty: 1, unitPrice: 10 }] }]);
o = await orderIn("CAN-1");
check(o.revenue === 0 && o.fees.source === "none" && o.profit === 0, "cancelled with no fees: all zero");
await sync([{ platform: "shopee", orderNo: "UNPAID-1", status: "unpaid", items: [{ sku: "A-1", qty: 1, unitPrice: 10 }] }]);
o = await orderIn("UNPAID-1");
check(o.profit === null && o.fees.source === "none", "unpaid: no profit yet");

// No-stock SKUs (cloning service, review package)
r = await api("/api/admin/inventory/mappings", { method: "POST", body: { platform: "shopee", platformSku: "CLONE-SVC", noStock: true } });
check(r.status === 201, "map a SKU as no stock");
const movesBefore = (await moves()).length;
r = await sync([{ platform: "shopee", orderNo: "SVC-1", status: "completed", orderedAt: new Date().toISOString(), items: [{ sku: "CLONE-SVC", qty: 1, unitPrice: 15 }] }]);
check(r.data.unmatchedSkus?.length === 0 && (await moves()).length === movesBefore, "no-stock SKU is known and never costed");
o = await orderIn("SVC-1");
check(o.revenue === 15 && o.cost === 0 && !o.costNote && o.items[0].noStock, "no-stock sale counts with zero cost");
await sync([{ platform: "shopee", orderNo: "REV-1", status: "completed", orderedAt: new Date().toISOString(), items: [{ sku: "REVIEW-PKG", qty: 1, unitPrice: 5 }] }]);
o = await orderIn("REV-1");
check(o.unmatched[0] === "REVIEW-PKG" && o.costNote === "unknown SKU", "unknown SKU flagged on the order");
const unmatchedBefore = (await api("/api/admin/inventory/sync-status")).data.unmatchedItems;
r = await api("/api/admin/inventory/mappings", { method: "POST", body: { platform: "shopee", platformSku: "REVIEW-PKG", noStock: true } });
check(r.data.attachedItems === 1 && (await orderIn("REV-1")).unmatched.length === 0, "mapping it as no stock fixes saved orders");
check((await api("/api/admin/inventory/sync-status")).data.unmatchedItems === unmatchedBefore - 1, "unknown SKU count drops");
r = await api("/api/admin/inventory/mappings");
const svc = r.data.mappings?.find((m) => m.platformSku === "CLONE-SVC");
check(svc?.noStock && svc.variantId === null && !r.data.unmatched.some((u) => u.sku === "REVIEW-PKG"), "mapping list shows no-stock SKUs");
r = await api(`/api/admin/inventory/mappings/${svc.id}`, { method: "PUT", body: { variantId: A, packQty: 1 } });
check(r.status === 200 && (await prisma.platformSku.findUnique({ where: { id: svc.id } })).noStock === false, "a no-stock mapping can be pointed at a product");

// Filters, search, paging
for (let i = 0; i < 30; i++) await sync([{ platform: "lazada", orderNo: `LZ-P${String(i).padStart(2, "0")}`, status: "completed", orderedAt: new Date(Date.now() - i * 60_000).toISOString(), items: [{ sku: "A-1", qty: 1, unitPrice: 10 }] }]);
r = await listOrders({ platform: "lazada", pageSize: "25", page: "2" });
check(r.data.total === 31 && r.data.orders.length === 6 && r.data.page === 2 && r.data.summary.orders === 31, "platform filter and paging: page 2 of 31 at 25 per page", `${r.data.total} / ${r.data.orders?.length}`);
r = await listOrders({ pageSize: "13" });
check(r.data.pageSize === 50, "rows per page defaults to 50");
r = await listOrders({ q: "LZ-P07" });
check(r.data.total === 1 && r.data.orders[0].orderNo === "LZ-P07", "search by order number");
r = await listOrders({ q: "CLONE" });
check(r.data.orders.some((x) => x.orderNo === "SVC-1"), "search by SKU");
r = await listOrders({ status: "returned" });
check(r.data.orders.every((x) => x.status === "returned") && r.data.total >= 2, "status filter");
const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
check((await listOrders({ from: tomorrow })).data.total === 0, "date filter");
r = await listOrders({ problem: "unmatched" });
check(r.data.orders.every((x) => x.unmatched.length > 0), "unknown-SKU filter");
r = await listOrders();
const sum = r.data.summary;
check(Math.abs(sum.profit - (sum.revenue - sum.cost - sum.fees)) < 0.011, "totals add up: profit = sales − cost − fees", JSON.stringify(sum));

// --- Phase 4: income report upload ------------------------------------------------------------------
// No real Shopee/Lazada/TikTok report was available, so these files are SYNTHETIC: one in each layout the
// importer supports (a column per fee; a fee-type column). They test the importer, not any platform's format.
const reports = await import(`${SRC}fee-reports.js`);
check(reports.amount("RM -3.20") === -3.2 && reports.amount("(1,234.50)") === -1234.5 && reports.amount("-") === null && Number.isNaN(reports.amount("abc")), "amounts read as exports write them");
check(reports.payoutDate("30/11/2026 14:05").toISOString() === "2026-11-30T06:05:00.000Z" && reports.payoutDate("2026-11-30").toISOString() === "2026-11-29T16:00:00.000Z" && reports.payoutDate("soon") === undefined, "payout dates in Malaysia time");
check(JSON.stringify(reports.parseCsv('a;b\n"x;1";"say ""hi"""\n')) === JSON.stringify([["a", "b"], ["x;1", 'say "hi"']]), "CSV: separators, quotes");
check(reports.orderNumber(267409447040544) === "267409447040544" && reports.orderNumber("'261128QK3M1A9 ") === "261128QK3M1A9", "order numbers: long digits and leading quotes");

const reportApi = (step, platform, buffer, { config, name = "report.xlsx", query = {} } = {}) =>
  api(`/api/admin/marketplace/reports/${step}?${new URLSearchParams({ platform, ...query })}`, {
    method: "POST",
    raw: buffer,
    headers: { "X-File-Name": encodeURIComponent(name), ...(config && { "X-Report-Config": encodeURIComponent(JSON.stringify(config)) }) },
  });

await sync([
  { platform: "shopee", orderNo: "RPT-1", status: "completed", orderedAt: new Date().toISOString(), items: [{ sku: "A-1", qty: 2, unitPrice: 15 }] },
  { platform: "shopee", orderNo: "RPT-2", status: "completed", orderedAt: new Date().toISOString(), items: [{ sku: "A-1", qty: 1, unitPrice: 30 }], fees: { commission: 9 } },
]);

const rwb = new ExcelJS.Workbook();
const rws = rwb.addWorksheet("Income");
rws.addRow(["Synthetic test report (not a real platform format)"]);
rws.addRow(["Period", "2026-11-01 - 2026-11-30"]);
rws.addRow([]);
rws.addRow(["Order ID", "Buyer", "Commission Fee", "Transaction Fee", "Service Fee", "AMS Commission", "Adjustment", "Payout Amount", "Payout Date"]);
rws.addRow(["RPT-1", "Tan", -3, -0.9, -1.5, -2, 0, 22.6, "2026-11-30 09:00"]);
rws.addRow(["RPT-1", "Tan", 0, 0, 0, 0, 1.2, 1.2, "2026-11-30 09:00"]); // an adjustment line for the same order
rws.addRow(["RPT-2", "Lim", "RM -3.00", "-0.90", "(1.50)", "", "", "24.60", "30/11/2026"]);
rws.addRow(["NOT-ON-SITE", "Wong", -1, -1, -1, 0, 0, 10, "2026-11-30"]);
rws.addRow(["", "", -5, 0, 0, 0, 0, 0, ""]);
rws.addRow(["RPT-2", "Lim", "abc", 0, 0, 0, 0, 0, "2026-11-30"]);
const wideFile = Buffer.from(await rwb.xlsx.writeBuffer());

r = await reportApi("inspect", "shopee", wideFile);
check(r.status === 200 && r.data.headerRow === 3 && r.data.columns[0].name === "Order ID" && r.data.columns[2].numeric && !r.data.columns[1].numeric && r.data.preset === null, "inspect finds the heading row under the title rows", JSON.stringify({ headerRow: r.data.headerRow, cols: r.data.columns?.map((c) => c.name) }));
const wideConfig = {
  sheet: "Income",
  headerRow: 3,
  orderCol: 0,
  layout: "wide",
  columns: { 2: "commission", 3: "transaction", 4: "service", 5: "affiliate", 6: "other", 7: "payout" },
  payoutDateCol: 8,
  negativeIsCharge: true,
  headerNames: r.data.columns.map((c) => c.name),
};
r = await reportApi("preview", "shopee", wideFile, { config: { ...wideConfig, orderCol: null } });
check(r.status === 400 && /order number/.test(r.data.error), "a mapping without the order number column is refused");
r = await reportApi("preview", "shopee", wideFile, { config: wideConfig });
const p1 = r.data.orders?.find((o) => o.orderNo === "RPT-1");
const p2 = r.data.orders?.find((o) => o.orderNo === "RPT-2");
check(r.data.counts?.orders === 3 && r.data.counts.matched === 2 && r.data.counts.notFound === 1 && r.data.counts.noOrderNo === 1 && r.data.counts.badAmounts === 1, "preview counts: 3 orders, 2 on the site, 1 not, 1 row without order no, 1 bad amount", JSON.stringify(r.data.counts));
// RPT-1: 3 + 0.9 + 1.5 + 2 − 1.2 (adjustment credited) = 6.20; payout 22.6 + 1.2
check(p1?.total === 6.2 && p1.parts.affiliate === 2 && p1.parts.other === -1.2 && p1.payout === 23.8 && p1.before?.source === "estimate", "two rows of one order summed; negatives flipped; credit stays negative", JSON.stringify(p1));
check(p2?.total === 5.4 && p2.before?.source === "sync" && p2.before.total === 9, "text amounts read; pushed fees shown as the current figure", JSON.stringify(p2));
check((await prisma.marketplaceOrder.findFirst({ where: { orderNo: "RPT-1" } })).feesSource === null, "preview saves nothing");

r = await reportApi("apply", "shopee", wideFile, { config: wideConfig, name: "Income Nov.xlsx" });
check(r.status === 200 && r.data.updated === 2, "apply saves 2 orders");
const saved1 = await prisma.marketplaceOrder.findFirst({ where: { orderNo: "RPT-1" } });
check(saved1.feesSource === "report" && Number(saved1.feeAffiliate) === 2 && Number(saved1.feeOther) === -1.2 && Number(saved1.payout) === 23.8 && saved1.paidOutAt?.toISOString() === "2026-11-30T01:00:00.000Z", "fees, payout and payout date saved", JSON.stringify({ src: saved1.feesSource, payout: saved1.payout, at: saved1.paidOutAt }));
o = await orderIn("RPT-1");
check(o.fees.source === "report" && o.fees.total === 6.2 && o.profit === Math.round((30 - o.cost - 6.2) * 100) / 100, "order page uses the report's fees in profit");
r = await api("/api/admin/marketplace/reports/history");
check(r.data[0]?.fileName === "Income Nov.xlsx" && r.data[0].ordersUpdated === 2 && r.data[0].notFound === 1 && r.data[0].feesTotal === 11.6, "upload history", JSON.stringify(r.data[0]));

await sync([{ platform: "shopee", orderNo: "RPT-2", status: "returned", orderedAt: new Date().toISOString(), items: [{ sku: "A-1", qty: 1, unitPrice: 30 }], fees: { commission: 99 }, payout: 1 }]);
const saved2 = await prisma.marketplaceOrder.findFirst({ where: { orderNo: "RPT-2" } });
check(saved2.status === "returned" && saved2.feesSource === "report" && Number(saved2.feeCommission) === 3 && Number(saved2.payout) === 24.6, "a later push changes the status but never the report's fees", JSON.stringify({ status: saved2.status, c: saved2.feeCommission, payout: saved2.payout }));

r = await reportApi("inspect", "shopee", wideFile);
check(r.data.preset?.orderCol === 0 && r.data.preset.columns["5"] === "affiliate" && r.data.preset.headerNames[5] === "AMS Commission", "mapping saved for the next Shopee report");

// Long layout: a fee-type column, as CSV, with a 15-digit order number
await sync([{ platform: "lazada", orderNo: "267409447040544", status: "completed", orderedAt: new Date().toISOString(), items: [{ sku: "A-1", qty: 2, unitPrice: 10 }] }]);
const csv = [
  "﻿Order No.,Fee Name,Amount,Release Date",
  "267409447040544,Item Price Credit,20.00,2026-11-28",
  "267409447040544,Commission,-1.50,2026-11-28",
  '267409447040544,Payment Fee,"-0.60",2026-11-28',
  "267409447040544,Affiliate Commission,-0.80,2026-11-28",
  "267409447040544,Mystery Charge,-0.10,2026-11-28",
  "999999999999999,Commission,-1.00,2026-11-28",
].join("\r\n");
const longFile = Buffer.from(csv, "utf8");
r = await reportApi("inspect", "lazada", longFile, { name: "statement.csv" });
const typeCol = r.data.columns?.find((c) => c.name === "Fee Name");
check(r.data.headerRow === 0 && typeCol?.distinct?.includes("Payment Fee") && r.data.columns[2].numeric, "CSV inspect lists the fee types", JSON.stringify(typeCol?.distinct));
const longConfig = {
  sheet: r.data.sheet,
  headerRow: 0,
  orderCol: 0,
  layout: "long",
  typeCol: 1,
  amountCol: 2,
  types: { "Item Price Credit": "ignore", Commission: "commission", "Payment Fee": "transaction", "Affiliate Commission": "affiliate" },
  payoutDateCol: 3,
  negativeIsCharge: true,
  headerNames: r.data.columns.map((c) => c.name),
};
r = await reportApi("preview", "lazada", longFile, { config: longConfig, name: "statement.csv" });
const lz = r.data.orders?.find((x) => x.orderNo === "267409447040544");
check(lz?.total === 2.9 && lz.parts.affiliate === 0.8 && lz.id && r.data.unmappedTypes?.[0]?.value === "Mystery Charge" && r.data.counts.notFound === 1, "fee lines mapped by type; unmapped types reported", JSON.stringify({ lz, unmapped: r.data.unmappedTypes }));
r = await reportApi("apply", "lazada", longFile, { config: longConfig, name: "statement.csv" });
check(r.status === 200 && (await orderIn("267409447040544")).fees.source === "report", "long-layout report applied");

r = await reportApi("apply", "tiktok", wideFile, { config: wideConfig });
check(r.status === 400 && /None of the orders/.test(r.data.error), "a report with no orders on the site saves nothing");
r = await reportApi("inspect", "shopee", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), { name: "old.xls" });
check(r.status === 400 && /\.xls/.test(r.data.error), "old .xls files are refused with a clear message");

// --- Phase 5: Profit & Loss, Expenses, Sales Performance --------------------------------------------
// Sales dated January 2030, so the period holds only what this section adds and every figure is exact.
const r2 = (n) => Math.round(n * 100) / 100;
r = await api("/api/admin/settings", { method: "PUT", body: { values: { gateway_fee_pct: "1.5", gateway_fee_per_order: "1" } } });
check(r.status === 200, "gateway fee settings saved");

const w30 = await prisma.order.create({
  data: { orderNo: "W-2030", status: "completed", paidAt: new Date("2030-01-10T04:00:00Z"), subtotal: 100, discount: 10, shippingFee: 8, total: 98, items: { create: [{ variantId: A, qty: 5, unitPrice: 20 }] } },
});
await costing.costWebsiteOrder(w30.id);
await sync([
  { platform: "shopee", orderNo: "S-2030", status: "completed", orderedAt: "2030-01-15T10:00:00+08:00", items: [{ sku: "A-1", qty: 2, unitPrice: 25 }] },
  { platform: "shopee", orderNo: "S-2030-RET", status: "returned", orderedAt: "2030-01-16T10:00:00+08:00", items: [{ sku: "A-1", qty: 1, unitPrice: 25 }], fees: { commission: 3 } },
]);
const inv30 = await prisma.document.create({
  data: { type: "invoice", year: 2030, seq: 1, docNo: "2030-001", status: "issued", issuedAt: new Date(), docDate: new Date("2030-01-20T00:00:00Z"), billToName: "Acme", total: 500, lines: { create: [{ variantId: A, description: "A", qty: 10, unitPrice: 50 }] } },
});

r = await api("/api/admin/expenses", { method: "POST", body: { date: "2030-01-05", category: "Advertising", amount: 0 } });
check(r.status === 400 && r.data.fields?.amount, "an expense needs an amount above 0");
const ads = (await api("/api/admin/expenses", { method: "POST", body: { date: "2030-01-05", category: "Advertising", amount: 80, note: "Shopee ads" } })).data;
await api("/api/admin/expenses", { method: "POST", body: { date: "2030-01-31", category: "Packaging", amount: "20.50" } });
const feb = (await api("/api/admin/expenses", { method: "POST", body: { date: "2030-02-01", category: "Rent", amount: 900 } })).data;
r = await api(`/api/admin/expenses/${ads.id}`, { method: "PUT", body: { date: "2030-01-05", category: "Advertising", amount: 100, note: "Shopee ads" } });
check(r.status === 200 && r.data.amount === 100, "edit an expense");
r = await api("/api/admin/expenses?from=2030-01-01&to=2030-01-31");
check(r.data.total === 120.5 && r.data.expenses.length === 2 && r.data.byCategory[0].category === "Advertising" && r.data.categories.includes("Courier"), "expenses for the month, by category");
check((await api(`/api/admin/expenses/${feb.id}`, { method: "DELETE" })).status === 200, "delete an expense");

r = await api("/api/admin/pnl?from=2030-01-01&to=2030-01-31&prevFrom=2029-12-01&prevTo=2029-12-31");
const pl = r.data.current;
const st = pl?.statement;
const webCost = await (async () => (await moves({ source: "website", sourceId: w30.id })).reduce((s, m) => s - m.qty * Number(m.unitCost), 0))();
const s30 = await prisma.marketplaceOrder.findFirst({ where: { orderNo: "S-2030" } });
const mktCost30 = (await moves({ source: "marketplace", sourceId: s30.id })).reduce((s, m) => s - m.qty * Number(m.unitCost), 0);
check(st?.sales.website === 90 && st.shipping === 8 && st.sales.shopee === 50 && st.sales.lazada === 0 && st.sales.b2b === 500 && st.revenue === 648, "revenue by channel: website less voucher, shipping on its own line, B2B by invoice date", JSON.stringify(st?.sales));
// Each sale's cost is rounded to the cent before adding up, as on the order pages.
const cogs30 = r2(r2(webCost) + r2(mktCost30));
check(st.cogs === cogs30 && st.grossProfit === r2(648 - cogs30), "cost of goods from the ledger, by sale date", `${st.cogs} vs ${cogs30}`);
// Shopee estimate: A's own 12.5% of 50 + 2% + 3% of 50 + RM 1 = 9.75; returned order keeps its real RM 3
check(st.platformFees === 12.75 && st.platformFeesEstimated === 9.75 && st.gatewayFees === 2.47, "platform fees (estimated + real on a return) and gateway fee 1.5% of 98 + RM 1", JSON.stringify({ p: st.platformFees, e: st.platformFeesEstimated, g: st.gatewayFees }));
check(st.expensesTotal === 120.5 && st.expenses.length === 2 && st.adjustments === 0, "expenses in the period only");
check(st.netProfit === r2(648 - st.cogs - 12.75 - 2.47 - 120.5), "net profit = revenue − cost − fees − expenses", `${st.netProfit}`);
const chW = pl.channels.find((c) => c.channel === "website");
check(chW.revenue === 98 && chW.fees === 2.47 && chW.profit === r2(98 - chW.cost - 2.47) && pl.channels.find((c) => c.channel === "shopee").orders === 1, "by channel");
const prodA = pl.products.find((x) => x.variantId === A);
check(prodA?.qty === 17 && prodA.revenue === 650, "by product: pieces and revenue across website, Shopee and B2B", JSON.stringify(prodA));
check(pl.warnings.unpaidInvoices === 500 && pl.warnings.unpaidInvoiceCount === 1 && pl.warnings.feesEstimated === 9.75 && pl.fullyCosted, "warnings: unpaid invoice, estimated fees");
check(r.data.previous?.statement.revenue === 0 && r.data.previous.statement.netProfit === 0, "previous period beside it");
await prisma.document.update({ where: { id: inv30.id }, data: { paidAt: new Date("2030-01-25T00:00:00Z") } });
check((await api("/api/admin/pnl?from=2030-01-01&to=2030-01-31")).data.current.warnings.unpaidInvoices === 0, "paid invoice no longer flagged");
check((await api("/api/admin/pnl?from=2030-02-01&to=2030-01-01")).status === 400, "bad period refused");

r = await fetch(`${base}/api/admin/pnl/export?from=2030-01-01&to=2030-01-31`, { headers: { cookie } });
const xwb = new ExcelJS.Workbook();
await xwb.xlsx.load(Buffer.from(await r.arrayBuffer()));
let netRow = null;
xwb.getWorksheet("Profit & Loss").eachRow((row) => {
  if (row.getCell(1).value === "Net profit") netRow = row.getCell(2).value;
});
check(r.status === 200 && netRow === st.netProfit && xwb.getWorksheet("By product").rowCount >= 2 && xwb.getWorksheet("By channel").rowCount === 6, "Excel export matches the page", `${netRow}`);

// B2B cost of goods is dated when the delivery order takes the stock; stock adjustments count as a loss
const myToday = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const monthStart = `${myToday.slice(0, 8)}01`;
const pnlNow = async () => (await api(`/api/admin/pnl?from=${monthStart}&to=${myToday}`)).data.current;
const before = await pnlNow();
const avgA = (await state(A)).avg;
const do30 = await prisma.document.create({ data: { type: "delivery_order", year: 2030, seq: 2, docNo: "DO-2030-002", status: "draft", docDate: new Date(), billToName: "Acme", sourceId: inv30.id, lines: { create: [{ variantId: A, description: "A", qty: 4, unitPrice: 0 }] } } });
await api(`/api/admin/documents/${do30.id}/issue`, { method: "POST" });
let after = await pnlNow();
check(r2(after.channels.find((c) => c.channel === "b2b").cost - before.channels.find((c) => c.channel === "b2b").cost) === r2(4 * avgA), "issuing a delivery order adds its cost to B2B cost of goods", `${avgA}`);
await api(`/api/admin/documents/${do30.id}/void`, { method: "POST" });
after = await pnlNow();
check(after.channels.find((c) => c.channel === "b2b").cost === before.channels.find((c) => c.channel === "b2b").cost, "voiding it takes the cost back out");
const qtyNow = (await state(A)).qty;
const adjWb = new ExcelJS.Workbook();
const adjWs = adjWb.addWorksheet("Opening costs");
adjWs.addRow(["SKU", "Qty on hand", "Unit cost (RM)"]);
adjWs.addRow(["A-1", String(qtyNow - 10), String(avgA)]);
await api("/api/admin/costing/opening/import?apply=1", { method: "POST", raw: Buffer.from(await adjWb.xlsx.writeBuffer()) });
after = await pnlNow();
check(r2(after.statement.adjustments - before.statement.adjustments) === r2(-10 * avgA), "10 pieces counted short: a stock adjustment loss at average cost", `${after.statement.adjustments}`);

r = await api("/api/admin/sales?from=2030-01-01&to=2030-01-31");
check(r.data.revenue === 648 && r.data.orders === 3 && r.data.channels.find((c) => c.channel === "b2b").revenue === 500, "Sales Performance across channels", JSON.stringify(r.data.channels));
const day10 = r.data.revenueByDay.find((d) => d.date === "2030-01-10");
check(day10?.website === 98 && r.data.revenueByDay.length === 31 && r.data.topProducts[0].product.startsWith("NTAG215"), "daily revenue per channel and top products");

// --- Sync API for the order bot: feesFinal, GET /status, GET /orders ----------------------------------
const key = { authorization: `Bearer ${process.env.SYNC_API_KEY}` };
const syncGet = (path) => api(`/api/sync${path}`, { headers: key });
const bot = { platform: "shopee", orderNo: "BOT-1", status: "shipped", orderedAt: new Date().toISOString(), items: [{ sku: "A-1", qty: 1, unitPrice: 20 }] };

r = await sync([{ ...bot, fees: { commission: 2, transaction: 0.5 }, payout: 17.5, feesFinal: false }]);
let saved = await prisma.marketplaceOrder.findFirst({ where: { orderNo: "BOT-1" } });
check(r.data.summary.created === 1 && saved.feesFinal === false, "feesFinal false saved with the escrow estimate");
o = await orderIn("BOT-1");
check(o.fees.source === "sync" && o.fees.final === false && o.fees.provisional, "order page: pushed, not final");
r = await sync([{ ...bot, status: "completed", fees: { commission: 2.1, transaction: 0.5 }, payout: 17.4, feesStatus: "final" }]);
saved = await prisma.marketplaceOrder.findFirst({ where: { orderNo: "BOT-1" } });
check(r.data.summary.updated === 1 && saved.feesFinal === true && Number(saved.feeCommission) === 2.1, 'feesStatus "final" after completion');
r = await sync([{ ...bot, status: "completed", fees: { commission: 2.1, transaction: 0.5 }, payout: 17.4, feesFinal: true }]);
check(r.data.summary.unchanged === 1, "same final fees again: unchanged");
r = await sync([{ ...bot, status: "completed", payout: 17.4 }]);
check(r.data.summary.unchanged === 1 && (await prisma.marketplaceOrder.findFirst({ where: { orderNo: "BOT-1" } })).feesFinal === true, "feesFinal left out keeps the saved value");
r = await sync([
  { ...bot, orderNo: "BOT-X", feesFinal: "yes" },
  { ...bot, orderNo: "BOT-Y", feesFinal: true, feesStatus: "estimated" },
  { ...bot, orderNo: "BOT-Z", feesStatus: "maybe" },
]);
check(r.data.summary.failed === 3 && /feesFinal must be/.test(r.data.orders[0].error) && /disagree/.test(r.data.orders[1].error), "bad feesFinal / feesStatus refused per order");
r = await sync([{ ...bot, orderNo: "BOT-2", fees: { commission: 1 }, feesFinal: false }]);
r = await sync([{ ...bot, orderNo: "BOT-2", fees: null }]);
check((await prisma.marketplaceOrder.findFirst({ where: { orderNo: "BOT-2" } })).feesFinal === null, "fees: null clears feesFinal too");
check((await prisma.marketplaceOrder.findFirst({ where: { orderNo: "RPT-1" } })).feesFinal === true, "income report fees are final");
r = await sync([{ platform: "shopee", orderNo: "RPT-1", status: "completed", items: [{ sku: "A-1", qty: 2, unitPrice: 15 }], fees: { commission: 50 }, feesFinal: false }]);
check(Number((await prisma.marketplaceOrder.findFirst({ where: { orderNo: "RPT-1" } })).feeCommission) === 3, "a push still never overrides report fees, even marked final or not");

// GET /status
check((await api("/api/sync/status")).status === 401, "status needs the sync key");
r = await sync([
  { ...bot, orderNo: "BOT-3" },
  { ...bot, status: "completed", fees: { commission: 2.1, transaction: 0.5 }, payout: 17.4, feesFinal: true },
  { ...bot, orderNo: "BOT-2", status: "completed" },
  { platform: "zalora", orderNo: "Z-1", status: "paid", items: [{ sku: "A-1", qty: 1 }] },
]);
await sync([{ platform: "lazada", orderNo: "LZ-BOT-1", status: "completed", orderedAt: new Date().toISOString(), items: [{ sku: "BOT-UNKNOWN", qty: 3, unitPrice: 5 }] }]);
await api("/api/sync/orders?dryRun=1", { method: "POST", body: { orders: [{ ...bot, orderNo: "DRY-1" }] }, headers: key });
r = await syncGet("/status");
const sp = r.data.platforms?.find((p) => p.platform === "shopee");
const lp = r.data.platforms?.find((p) => p.platform === "lazada");
check(r.status === 200 && sp?.lastRun?.created === 1 && sp.lastRun.updated === 1 && sp.lastRun.unchanged === 1 && sp.lastRun.failed === 0, "last Shopee run: 1 created, 1 updated, 1 unchanged (dry runs not recorded)", JSON.stringify(sp?.lastRun));
check(r.data.unknownPlatform?.failed === 1, "orders with an unreadable platform counted separately");
check(sp.ordersSaved === (await prisma.marketplaceOrder.count({ where: { platform: "shopee" } })) && sp.byStatus.completed >= 1 && sp.lastSyncAt, "orders saved per platform, by status");
const notFinalShopee = await prisma.marketplaceOrder.count({ where: { platform: "shopee", status: { in: ["paid", "shipped", "completed"] }, OR: [{ feesSource: null }, { feesSource: "sync", feesFinal: { not: true } }] } });
check(sp.soldWithoutFinalFees === notFinalShopee, "sold orders without final fees", `${sp.soldWithoutFinalFees}`);
const unk = lp?.unmatchedSkus.find((u) => u.sku === "BOT-UNKNOWN");
check(unk?.orders === 1 && unk.qty === 3 && !sp.unmatchedSkus.some((u) => u.sku === "CLONE-SVC" || u.sku === "REVIEW-PKG"), "unmatched SKUs per platform with order counts; no-stock SKUs aren't unmatched", JSON.stringify(lp?.unmatchedSkus));

// GET /orders
r = await syncGet("/orders?platform=shopee&limit=5");
const total = await prisma.marketplaceOrder.count({ where: { platform: "shopee" } });
let seen = [...r.data.orders];
let cursor = r.data.next;
while (cursor) {
  const pg = await syncGet(`/orders?platform=shopee&limit=5&after=${cursor}`);
  seen.push(...pg.data.orders);
  cursor = pg.data.next;
}
check(seen.length === total && new Set(seen.map((x) => x.orderNo)).size === total, "orders list pages through every saved Shopee order once", `${seen.length}/${total}`);
r = await syncGet("/orders?orderNo=BOT-1,LZ-BOT-1");
const b1 = r.data.orders.find((x) => x.orderNo === "BOT-1");
check(r.data.orders.length === 2 && b1.feesSource === "sync" && b1.feesFinal === true && b1.payout === 17.4 && r.data.orders.find((x) => x.orderNo === "LZ-BOT-1").unmatchedSkus[0] === "BOT-UNKNOWN", "lookup by order number with fees status and payout");
check((await syncGet(`/orders?since=${Math.floor(Date.now() / 1000) + 3600}`)).data.orders.length === 0, "since filters by last change");
check((await syncGet("/orders?status=returned")).data.orders.every((x) => x.status === "returned"), "status filter");
check((await syncGet("/orders?status=lost")).status === 400 && (await syncGet("/orders?after=abc")).status === 400, "bad status or cursor refused");

// --- Shopee raw statuses, "delivered", IN_CANCEL -------------------------------------------------------
const { mapStatus } = await import(`${SRC}routes/sync.js`);
const expected = {
  UNPAID: "unpaid", READY_TO_SHIP: "paid", PROCESSED: "paid", RETRY_SHIP: "paid", SHIPPED: "shipped",
  TO_CONFIRM_RECEIVE: "delivered", delivered: "delivered", COMPLETED: "completed", IN_CANCEL: "keep",
  CANCELLED: "cancelled", TO_RETURN: "returned", "Ready-To-Ship": "paid", " to confirm receive ": "delivered",
};
const wrong = Object.entries(expected).filter(([sent, saved]) => mapStatus(sent) !== saved);
check(wrong.length === 0 && mapStatus("LOST") === undefined, "Shopee statuses map as documented, any case", JSON.stringify(wrong));

const shp = (orderNo, status, extra = {}) => ({ platform: "shopee", orderNo, status, orderedAt: new Date().toISOString(), total: 80, items: [{ sku: "A-1", qty: 2, unitPrice: 50 }], ...extra });
r = await sync([shp("SHP-1", "READY_TO_SHIP")]);
check(r.data.orders[0].status === "paid" && r.data.orders[0].platformStatus === "READY_TO_SHIP", "READY_TO_SHIP saved as paid; the raw status comes back");
const qtyBefore = (await state(A)).qty;
r = await sync([shp("SHP-1", "TO_CONFIRM_RECEIVE", { fees: { commission: 5 }, feesFinal: false })]);
let shp1 = await prisma.marketplaceOrder.findFirst({ where: { orderNo: "SHP-1" } });
check(r.data.orders[0].status === "delivered" && shp1.status === "delivered" && shp1.platformStatus === "TO_CONFIRM_RECEIVE", "TO_CONFIRM_RECEIVE saved as delivered, not completed");
check((await state(A)).qty === qtyBefore, "paid to delivered: cost stays taken once (delivered counts as sold)");
o = await orderIn("SHP-1");
check(o.status === "delivered" && o.revenue === 100 && o.cost > 0 && o.fees.provisional && o.platformStatus === "TO_CONFIRM_RECEIVE", "delivered counts as a sale with cost; fees not final", JSON.stringify({ revenue: o.revenue, cost: o.cost }));
check(o.revenue === 100 && o.total === 80, "revenue uses the items' prices (100), not what the buyer paid after vouchers (80)");
r = await listOrders({ status: "delivered" });
check(r.data.total >= 1 && r.data.orders.every((x) => x.status === "delivered"), "Marketplace Orders filters by delivered");
r = await syncGet("/status");
check(r.data.platforms.find((p) => p.platform === "shopee").byStatus.delivered === 1, "sync status counts delivered separately");
r = await syncGet("/orders?status=TO_CONFIRM_RECEIVE");
check(r.data.orders.length === 1 && r.data.orders[0].orderNo === "SHP-1" && r.data.orders[0].platformStatus === "TO_CONFIRM_RECEIVE", "saved-orders lookup takes Shopee statuses too");
check((await syncGet("/orders?status=IN_CANCEL")).status === 400, "IN_CANCEL isn't a saved status to filter by");
r = await sync([shp("SHP-1", "COMPLETED", { fees: { commission: 5 }, feesFinal: true })]);
check(r.data.orders[0].status === "completed" && (await state(A)).qty === qtyBefore, "then COMPLETED: settled, still costed once");

r = await sync([shp("SHP-2", "PROCESSED")]);
const qtyPaid = (await state(A)).qty;
r = await sync([shp("SHP-2", "IN_CANCEL")]);
const shp2 = await prisma.marketplaceOrder.findFirst({ where: { orderNo: "SHP-2" } });
check(r.data.orders[0].status === "paid" && shp2.status === "paid" && shp2.platformStatus === "IN_CANCEL" && (await state(A)).qty === qtyPaid, "IN_CANCEL on a saved order keeps its status (paid, still costed) and records the request");
r = await sync([shp("SHP-2", "CANCELLED")]);
check(r.data.orders[0].status === "cancelled" && (await state(A)).qty === qtyPaid + 2, "then CANCELLED: cost reversed");
r = await sync([shp("SHP-3", "IN_CANCEL")]);
check(r.data.orders[0].result === "created" && r.data.orders[0].status === "unpaid" && (await state(A)).qty === qtyPaid + 2, "IN_CANCEL on a new order: saved as unpaid, not a sale yet");
r = await sync([shp("SHP-3", "RETRY_SHIP")]);
check(r.data.orders[0].status === "paid" && (await state(A)).qty === qtyPaid, "cancellation refused (RETRY_SHIP): now paid and costed");
r = await sync([shp("SHP-3", "TO_RETURN")]);
check(r.data.orders[0].status === "returned" && (await state(A)).qty === qtyPaid + 2, "TO_RETURN saved as returned, cost reversed");
r = await sync([shp("SHP-4", "LOST")]);
check(r.data.orders[0].result === "error" && /to_confirm_receive/.test(r.data.orders[0].error) && /in_cancel/.test(r.data.orders[0].error), "unknown status refused with the accepted list");

// --- RMB purchases: the day's rate, Taobao/1688 defaults ---------------------------------------------
// The FX sources are replaced with fakes, so the test never calls the internet.
const fx = await import(`${SRC}fx.js`);
let fxCalls = 0;
let fxDown = false;
fx.setFxSources([
  async (currency, date) => {
    fxCalls++;
    if (fxDown) throw new Error("source down");
    if (currency !== "CNY") throw new Error("not in the fake");
    return { rate: date === "2026-11-27" ? 0.61951 : 0.62007, rateDate: date, source: "fake ECB" };
  },
]);
const fxGet = (q) => api(`/api/admin/purchasing/fx-rate?${new URLSearchParams(q)}`);
r = await fxGet({ currency: "RMB", date: "2026-11-27" });
check(r.status === 200 && r.data.rate === 0.61951 && r.data.currency === "CNY" && r.data.status === "live" && fxCalls === 1, "RMB rate for a past day fetched", JSON.stringify(r.data));
r = await fxGet({ currency: "CNY", date: "2026-11-27" });
check(r.data.status === "cached" && r.data.rate === 0.61951 && fxCalls === 1, "same day again: from the cache, no new fetch");
r = await fxGet({ currency: "CNY", date: "2099-01-01" });
check(r.data.date === fx.todayMY() && r.data.rate === 0.62007, "a future date uses today's rate");
fxDown = true;
r = await fxGet({ currency: "CNY", date: "2026-10-01" });
check(r.data.status === "stale" && r.data.rate > 0 && r.data.rateDate, "source down: the last rate fetched is offered, marked stale", JSON.stringify(r.data));
r = await fxGet({ currency: "JPY", date: "2026-10-01" });
check(r.data.status === "none" && r.data.rate === null, "no rate at all: enter it by hand");
check((await fxGet({ currency: "MYR" })).data.rate === 1 && (await fxGet({ currency: "RM!" })).status === 400 && (await fxGet({ currency: "CNY", date: "30/11" })).status === 400, "MYR is 1; bad currency or date refused");
fxDown = false;

r = await api("/api/admin/purchasing", { method: "POST", body: { supplier: "Yiwu Tags", source: "alibaba", orderDate: "2026-11-27", currency: "RMB", exchangeRate: 0.61951, lines: [{ variantId: A, description: "A", qty: 100, unitPrice: 10 }] } });
check(r.status === 400 && r.data.fields?.source, "unknown source refused");
r = await api("/api/admin/purchasing", { method: "POST", body: { supplier: "Yiwu Tags", source: "1688", orderDate: "2026-11-27", currency: "RMB", exchangeRate: 0.61951, lines: [{ variantId: A, description: "A", qty: 100, unitPrice: 10 }] } });
const rmbPo = r.data;
check(r.status === 201 && rmbPo.source === "1688" && rmbPo.currency === "CNY" && rmbPo.exchangeRate === 0.61951, "1688 purchase saved in RMB (stored as CNY) with the rate used");
check(rmbPo.totalPaid === 1000 && rmbPo.total === 619.51 && rmbPo.lines[0].unitPrice === 10 && rmbPo.lines[0].unitCost === 6.1951, "original RMB 1,000 kept beside RM 619.51; line RMB 10 = RM 6.1951");
r = await api(`/api/admin/purchasing/${rmbPo.id}/receipts`, { method: "POST", body: { receivedOn: "2026-12-01", lines: [{ lineId: rmbPo.lines[0].id, qty: 100 }] } });
const rmbMove = (await moves({ source: "purchase", sourceId: r.data.receipts[0].id }))[0];
check(r.status === 201 && Number(rmbMove.unitCost) === 6.1951, "costing gets the MYR cost, RM 6.1951 a piece");
r = await api("/api/admin/purchasing", { method: "POST", body: { supplier: "Taobao shop", source: "taobao", orderDate: "2026-11-27", lines: [{ variantId: A, description: "A", qty: 10, unitPrice: 1.5 }] } });
check(r.data.source === "taobao" && r.data.currency === "MYR" && r.data.exchangeRate === 1 && r.data.total === 15, "Taobao purchase in MYR at rate 1");
const listed = (await api("/api/admin/purchasing")).data.orders;
check(listed.find((x) => x.id === rmbPo.id)?.source === "1688" && listed.some((x) => x.source === null && x.currency === "MYR" && x.exchangeRate === 1), "list shows the source; purchases without one stay MYR at rate 1");

// --- Fee rates API: dated estimate rates, charges, status ----------------------------------------------
const ratesApi = (body, q = "") => api(`/api/sync/fee-rates${q}`, { method: "PUT", body, headers: key });
const tday = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const tt = (orderNo, orderedAt, extra = {}) => ({ platform: "tiktok", orderNo, status: "completed", orderedAt, items: [{ sku: "A-1", qty: 2, unitPrice: 50 }], ...extra });
check((await api("/api/sync/fee-rates")).status === 401, "fee rates need the sync key");
r = await syncGet("/fee-rates?platform=shopee");
const shopeeNow = r.data.platforms?.[0];
check(r.status === 200 && shopeeNow?.current.commissionPct === 10 && shopeeNow.current.perOrder === 1 && shopeeNow.history.some((h) => h.source === "baseline") && shopeeNow.history.some((h) => h.source === "settings"), "Shopee rates set on the Settings page were kept as dated versions", JSON.stringify(shopeeNow?.current));

await sync([
  tt("TT-OLD", "2026-11-01T10:00:00+08:00"),
  tt("TT-NEW", new Date().toISOString()),
  tt("TT-FINAL", new Date().toISOString(), { fees: { commission: 7 }, feesFinal: true }),
  tt("TT-CHG", new Date().toISOString(), { charges: { sellerVoucher: 3, promotion: 1.5 } }),
]);
o = await orderIn("TT-CHG");
// TikTok has no rates yet: RM 1 fulfillment default + charges 3 + 1.50
check(o.fees.source === "estimate" && o.fees.parts.sellerVoucher === 3 && o.fees.parts.promotion === 1.5 && o.fees.parts.other === 1 && o.fees.total === 5.5, "charges pushed on their own are added to the estimate", JSON.stringify(o.fees.parts));
r = await sync([{ ...tt("TT-BAD", new Date().toISOString()), fees: { commission: 1 }, charges: { sellerVoucher: 1 } }, { ...tt("TT-BAD2", new Date().toISOString()), charges: { voucher: 1 } }]);
check(r.data.summary.failed === 2 && /either fees or charges/.test(r.data.orders[0].error) && /Unknown charges key/.test(r.data.orders[1].error), "fees and charges together, or an unknown charge, are refused");

const versionsBefore = await prisma.feeRateVersion.count();
r = await ratesApi({ platform: "tiktok", commissionPct: 6, perOrder: 0.5, note: "TikTok Dec rates" }, "?dryRun=1");
const dry = r.data.results?.[0];
// Before (default RM 1 per order): TT-NEW 1.00 + TT-CHG 1.00 + charges 4.50 = 6.50.
// After (test rates 6% and RM 0.50): TT-NEW 6% of 100 + 0.50 = 6.50; TT-CHG 6.50 + 4.50 = 11.00 -> 17.50.
check(r.status === 200 && r.data.dryRun && dry.result === "would_change" && dry.reEstimated === 2 && dry.untouchedRealFees === 1 && dry.estimatedFees.before === 6.5 && dry.estimatedFees.after === 17.5, "dry run: 2 estimated orders re-estimated, the final one untouched", JSON.stringify(dry));
check((await prisma.feeRateVersion.count()) === versionsBefore, "dry run saves nothing");
r = await ratesApi({ platform: "TikTok Shop", commissionPct: 6, perOrder: 0.5, note: "TikTok Dec rates" });
check(r.data.results?.[0].result === "changed" && r.data.results[0].version.effectiveFrom === tday && r.data.results[0].changed.commissionPct.to === 6, "rates changed from today");
const ttVersions = await prisma.feeRateVersion.findMany({ where: { platform: "tiktok" }, orderBy: { id: "asc" } });
check(ttVersions.length === 2 && ttVersions[0].source === "baseline" && ttVersions[0].effectiveFrom.toISOString().slice(0, 10) === "2000-01-01" && Number(ttVersions[0].commissionPct) === 0, "first change keeps the old rates as a baseline");
check((await orderIn("TT-NEW")).fees.total === 6.5 && (await orderIn("TT-NEW")).fees.ratesFrom === tday, "an estimated order from today uses the new rates");
check((await orderIn("TT-OLD")).fees.total === 1 && (await orderIn("TT-OLD")).fees.ratesFrom === "2000-01-01", "an older estimated order keeps the rates of its day (baseline: RM 1 fulfillment only)");
check((await orderIn("TT-FINAL")).fees.total === 7 && (await orderIn("TT-FINAL")).fees.final === true, "an order with final fees is untouched");
check((await api("/api/admin/settings")).data.find((s) => s.key === "fee_tiktok_commission_pct")?.value === 6, "Settings page shows the rate in effect today");

r = await ratesApi({ platform: "tiktok", servicePct: 1 });
check(r.data.results[0].rates.commissionPct === 6 && r.data.results[0].rates.servicePct === 1, "a partial change keeps the other rates");
r = await ratesApi({ platform: "tiktok", commissionPct: 6, servicePct: 1 });
check(r.data.results[0].result === "unchanged", "same rates again: unchanged, nothing saved");
r = await ratesApi({ changes: [{ platform: "tiktok", effectiveFrom: "2030-01-01", rates: { promotionPct: 2 }, note: "Voucher Xtra from 2030" }] });
check(r.data.results[0].result === "changed" && (await api("/api/admin/settings")).data.find((s) => s.key === "fee_tiktok_promotion_pct")?.value === 0, "a future change doesn't touch today's Settings");
await sync([tt("TT-2030", "2030-02-01T10:00:00+08:00")]);
o = await orderIn("TT-2030");
check(o.fees.parts.promotion === 2 && o.fees.parts.commission === 6 && o.fees.ratesFrom === "2030-01-01", "an order after the future date uses it (2% promotion)", JSON.stringify(o.fees.parts));
for (const [body, label] of [
  [{ platform: "tiktok", commissionPct: 150 }, "over 100%"],
  [{ platform: "tiktok", commission: 5 }, "unknown field"],
  [{ platform: "zalora", commissionPct: 5 }, "bad platform"],
  [{ platform: "tiktok", effectiveFrom: "1/12/2026", commissionPct: 5 }, "bad date"],
  [{ platform: "tiktok", note: "nothing" }, "no rate"],
]) {
  r = await ratesApi(body);
  check(r.status === 400, `refused: ${label}`, r.data.error);
}

r = await syncGet("/status");
const ttStatus = r.data.platforms.find((p) => p.platform === "tiktok");
check(r.data.feeRatesChangedAt && ttStatus.feeRates.current.commissionPct === 6 && ttStatus.feeRates.upcoming.length === 1 && ttStatus.feeRates.lastChange.effectiveFrom === "2030-01-01", "sync status shows current, upcoming and the last change", JSON.stringify(ttStatus.feeRates.current));
r = await syncGet("/fee-rates?platform=tiktok&history=10");
check(r.data.platforms[0].history.length === 4 && r.data.platforms[0].history[0].note === "Voucher Xtra from 2030" && r.data.fields.promotionPct, "history newest first, with notes");
check((await syncGet("/fee-rates?platform=zalora")).status === 400, "unknown platform refused");

r = await api("/api/admin/settings", { method: "PUT", body: { values: { fee_lazada_commission_pct: "4" } } });
const lzVersions = await prisma.feeRateVersion.findMany({ where: { platform: "lazada" }, orderBy: { id: "asc" } });
check(r.status === 200 && lzVersions.length === 2 && lzVersions[1].source === "settings" && Number(lzVersions[1].commissionPct) === 4 && Number(lzVersions[0].commissionPct) === 0, "a Settings page change is dated from today, old rate kept as baseline");

await sync([tt("TT-CHG", new Date().toISOString(), { charges: null })]);
check((await orderIn("TT-CHG")).fees.total === 7.5, "charges: null clears them (6% + 0.50 + 1% of 100)");
r = await sync([{ platform: "shopee", orderNo: "RPT-1", status: "completed", items: [{ sku: "A-1", qty: 2, unitPrice: 15 }], charges: { sellerVoucher: 9 } }]);
check(Number((await prisma.marketplaceOrder.findFirst({ where: { orderNo: "RPT-1" } })).sellerVoucher) === 0, "charges never change report fees");

server.close();
await prisma.$disconnect();
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
