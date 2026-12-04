// End-to-end check of voiding a paid website order (POST /api/admin/orders/:id/void, voidPaidOrder in
// server/src/orders.js) against a throwaway LOCAL MySQL. It deletes every row in the tables it uses, so it
// refuses any other database.
//
// Usage, from the repo root, with a disposable MySQL on 127.0.0.1 and all migrations applied:
//   DB_HOST=127.0.0.1 DB_PORT=3318 DB_USER=root DB_PASSWORD=... DB_NAME=wyr_test NODE_ENV=development \
//   ADMIN_USERNAME=tester ADMIN_PASSWORD=... SESSION_SECRET=... node _handoff/void-e2e.mjs
if (process.env.DB_HOST !== "127.0.0.1" || process.env.DB_NAME !== "wyr_test") throw new Error("Refusing: DB_HOST must be 127.0.0.1 and DB_NAME wyr_test (this script wipes tables).");

const SRC = new URL("../server/src/", import.meta.url).href;
await import(`${SRC}env.js`);
const { prisma } = await import(`${SRC}db.js`);
const { loadSettings } = await import(`${SRC}settings.js`);
const { createApp } = await import(`${SRC}app.js`);
const { costWebsiteOrder } = await import(`${SRC}costing.js`);
const { settlePaidOrder, STOCK_TX } = await import(`${SRC}orders.js`);
const { buildSales } = await import(`${SRC}pnl.js`);

let failures = 0;
const check = (ok, label, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${extra ? `  ${extra}` : ""}`);
};

for (const t of ["cost_movements", "item_costs", "stock_movements", "document_lines", "documents", "clients", "order_items", "payments", "orders", "vouchers", "inventory", "product_variants", "products", "stores", "settings"]) {
  await prisma.$executeRawUnsafe(`DELETE FROM \`${t}\``);
}
await loadSettings();

const store = await prisma.store.create({ data: { name: "Test" } });
const p = await prisma.product.create({ data: { storeId: store.id, name: "NTAG215 sticker", variants: { create: [{ sku: "A-1", price: 2 }] } }, include: { variants: true } });
const A = p.variants[0].id;
await prisma.inventory.create({ data: { variantId: A, available: 10, safetyBuffer: 0 } });
await prisma.voucher.create({ data: { code: "TEST5", type: "percent", value: 5, usedCount: 0 } });
// Costing started an hour ago, 10 pieces at RM 1.50.
await prisma.setting.create({ data: { key: "_costing_started_at", value: new Date(Date.now() - 3_600_000).toISOString() } });
await prisma.itemCost.create({ data: { variantId: A, qty: 10, avgCost: 1.5 } });

let seq = 0;
async function paidOrder(qty, voucherCode = null) {
  const o = await prisma.order.create({
    data: { orderNo: `TEST-${++seq}`, email: "void@example.com", status: "pending_payment", subtotal: 2 * qty, total: 2 * qty, shippingFee: 0, voucherCode, items: { create: [{ variantId: A, qty, unitPrice: 2 }] } },
  });
  await prisma.$executeRaw`UPDATE inventory SET reserved = reserved + ${qty} WHERE variant_id = ${A}`;
  await prisma.$transaction((tx) => settlePaidOrder(tx, o.id), STOCK_TX);
  await costWebsiteOrder(o.id);
  return o;
}
const stock = async () => (await prisma.inventory.findUnique({ where: { variantId: A } })).available;
const costQty = async () => (await prisma.itemCost.findUnique({ where: { variantId: A } })).qty;
const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const websiteSales = async () => (await buildSales(today, today)).channels.find((c) => c.channel === "website");

const server = createApp().listen(0);
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}`;
let cookie = "";
async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(base + path, { method, headers: { ...(cookie && { cookie }), ...(body && { "content-type": "application/json" }) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  const text = await res.text();
  try {
    return { status: res.status, data: JSON.parse(text) };
  } catch {
    return { status: res.status, data: text };
  }
}

try {
  check((await api(`/api/admin/orders/1/void`, { method: "POST" })).status === 401, "void needs the admin login");
  check((await api("/api/auth/login", { method: "POST", body: { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD } })).status === 200, "admin login");

  // --- A paid order with a voucher, voided with its stock put back -----------------------------------
  const o1 = await paidOrder(3, "TEST5");
  check((await stock()) === 7, "paid order takes 3 pieces of website stock", `available ${await stock()}`);
  check((await prisma.voucher.findUnique({ where: { code: "TEST5" } })).usedCount === 1, "paid order uses the voucher once");
  check((await costQty()) === 7, "paid order is costed (3 pieces out)");
  let s = await websiteSales();
  check(s.orders === 1 && s.revenue === 6, "sales count the paid order", JSON.stringify(s));

  let r = await api(`/api/admin/orders/${o1.id}/void`, { method: "POST", body: { restock: true } });
  check(r.status === 200 && r.data.status === "voided" && r.data.voidedAt, "void returns the voided order", `${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);
  check((await stock()) === 10, "restock puts the 3 pieces back", `available ${await stock()}`);
  const mv = await prisma.stockMovement.findFirst({ where: { orderId: o1.id, reason: "void" } });
  check(mv?.delta === 3, "the restock is logged as a stock movement");
  check((await prisma.voucher.findUnique({ where: { code: "TEST5" } })).usedCount === 0, "voucher use is given back");
  check((await costQty()) === 10, "costing ledger takes the pieces back");
  const back = await prisma.costMovement.findFirst({ where: { source: "website", sourceId: o1.id, qty: { gt: 0 } } });
  check(back && Number(back.unitCost) === 1.5, "returned at the cost they left with");
  s = await websiteSales();
  check(s.orders === 0 && s.revenue === 0, "sales no longer count it", JSON.stringify(s));
  const list = await api("/api/admin/orders?tab=cancelled");
  check(list.data.orders?.some((o) => o.id === o1.id && o.status === "voided"), "it shows in the Cancelled & voided tab");
  check((await api("/api/admin/orders?tab=completed")).data.counts?.cancelled === 1, "tab count includes it");
  check((await api(`/api/admin/orders/${o1.id}/invoice.pdf`)).status === 409, "no invoice for a voided order");
  const csv = await api("/api/admin/orders/export.csv");
  check(!String(csv.data).includes(o1.orderNo), "left out of the BigSeller CSV export");

  r = await api(`/api/admin/orders/${o1.id}/void`, { method: "POST", body: { restock: true } });
  check(r.status === 409 && (await stock()) === 10, "voiding twice is refused and changes nothing", `${r.status} ${r.data.error}`);

  // A repeated gateway callback must not revive it.
  const revived = await prisma.$transaction((tx) => settlePaidOrder(tx, o1.id), STOCK_TX);
  const after = await prisma.order.findUnique({ where: { id: o1.id } });
  check(after.status === "voided" && (await stock()) === 10, "a late payment callback doesn't revive a voided order", `settle -> ${revived}`);

  // --- Voided without restock: stock stays as it is ------------------------------------------------------
  const o2 = await paidOrder(2);
  await prisma.order.update({ where: { id: o2.id }, data: { status: "shipped", shippedAt: new Date() } });
  r = await api(`/api/admin/orders/${o2.id}/void`, { method: "POST", body: {} });
  check(r.status === 200 && (await stock()) === 8, "without restock the website stock is left alone", `available ${await stock()}`);
  check((await costQty()) === 10, "the costing still takes the pieces back");

  // --- An order with a live invoice document can't be voided until the invoice is ---------------------------
  const o3 = await paidOrder(1);
  const doc = await prisma.document.create({ data: { type: "invoice", year: 2026, seq: 1, docNo: "2026-001", docDate: new Date(), billToName: "Tester", orderId: o3.id } });
  r = await api(`/api/admin/orders/${o3.id}/void`, { method: "POST", body: { restock: true } });
  check(r.status === 409 && /2026-001/.test(r.data.error) && (await prisma.order.findUnique({ where: { id: o3.id } })).status === "paid", "refused while its invoice isn't void", r.data.error);
  await prisma.document.update({ where: { id: doc.id }, data: { status: "void" } });
  r = await api(`/api/admin/orders/${o3.id}/void`, { method: "POST", body: { restock: true } });
  check(r.status === 200, "allowed once the invoice is void");

  // --- Unpaid and unknown orders ---------------------------------------------------------------------------
  const pending = await prisma.order.create({ data: { orderNo: "TEST-P", email: "void@example.com", status: "pending_payment", total: 2 } });
  r = await api(`/api/admin/orders/${pending.id}/void`, { method: "POST" });
  check(r.status === 409, "an unpaid order can't be voided", r.data.error);
  check((await api(`/api/admin/orders/999999/void`, { method: "POST" })).status === 404, "unknown order is 404");
} finally {
  server.close();
  await prisma.$disconnect();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
