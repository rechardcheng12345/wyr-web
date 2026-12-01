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
  "purchase_receipt_costs", "purchase_receipt_lines", "purchase_receipts", "purchase_order_lines", "purchase_orders",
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

server.close();
await prisma.$disconnect();
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
