// End-to-end check of new products from BigSeller (POST /api/sync/products, server/src/product-sync.js) and
// the admin side of it (Products › New from BigSeller) against a throwaway LOCAL MySQL. It deletes every row
// in the tables it uses, so it refuses any other database.
//
// Usage, from the repo root, with a disposable MySQL on 127.0.0.1 and all migrations applied:
//   DB_HOST=127.0.0.1 DB_PORT=3319 DB_USER=root DB_PASSWORD=... DB_NAME=wyr_test NODE_ENV=development \
//   ADMIN_USERNAME=tester ADMIN_PASSWORD=... SESSION_SECRET=... SYNC_API_KEY=<24+ chars> \
//   node _handoff/product-sync-e2e.mjs
if (process.env.DB_HOST !== "127.0.0.1" || process.env.DB_NAME !== "wyr_test") throw new Error("Refusing: DB_HOST must be 127.0.0.1 and DB_NAME wyr_test (this script wipes tables).");
// A push that creates products alerts the owner; never from a test run.
process.env.NTFY_NOTIFCATION_TOPIC = "";

const SRC = new URL("../server/src/", import.meta.url).href;
await import(`${SRC}env.js`);
const { prisma } = await import(`${SRC}db.js`);
const { loadSettings } = await import(`${SRC}settings.js`);
const { createApp } = await import(`${SRC}app.js`);

let failures = 0;
const check = (ok, label, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${extra ? `  ${extra}` : ""}`);
};

for (const t of [
  "cost_movements", "item_costs", "stock_movements", "marketplace_order_items", "marketplace_orders", "platform_skus",
  "document_lines", "documents", "clients", "order_items", "payments", "orders",
  "purchase_receipt_costs", "purchase_receipt_lines", "purchase_receipts", "purchase_order_lines", "purchase_orders", "variant_fee_rates",
  "sync_runs", "fee_rate_versions", "price_tiers", "product_images", "product_faqs", "product_videos", "marketplace_listings",
  "inventory", "product_variants", "products", "stores", "settings",
]) {
  await prisma.$executeRawUnsafe(`DELETE FROM \`${t}\``);
}
await loadSettings();

const store = await prisma.store.create({ data: { name: "Test" } });
const live = await prisma.product.create({
  data: { storeId: store.id, name: "NTAG215 sticker", slug: "ntag215-sticker", parentSku: "NT215", variants: { create: [{ sku: "NT215-25", variationName: "25mm", price: 3 }] } },
  include: { variants: true },
});
const liveVariant = live.variants[0].id;
await prisma.inventory.create({ data: { variantId: liveVariant, available: 100 } });
await prisma.platformSku.create({ data: { platform: "shopee", platformSku: "NT215-PK10", variantId: liveVariant, packQty: 10, matchMethod: "manual" } });

const server = createApp().listen(0);
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}`;
let cookie = "";
async function api(path, { method = "GET", body, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(cookie && { cookie }), ...(body && { "content-type": "application/json" }), ...headers },
    body: body ? JSON.stringify(body) : undefined,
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
const key = { authorization: `Bearer ${process.env.SYNC_API_KEY}` };
const push = (products, query = "") => api(`/api/sync/products${query}`, { method: "POST", body: { products }, headers: key });
const item = (r, sku) => r.data.items.find((i) => i.sku === sku);
const productOf = (sku) => prisma.product.findFirst({ where: { variants: { some: { sku } } }, include: { variants: { include: { inventory: true }, orderBy: { id: "asc" } }, images: true } });

// A marketplace order saved before its SKU exists on the site: an "unknown SKU" line.
let r = await api("/api/sync/orders", { method: "POST", headers: key, body: { orders: [{ platform: "lazada", orderNo: "LZ-1", status: "completed", items: [{ sku: "NEW-1", qty: 2, unitPrice: 9.9 }] }] } });
check(r.data.unmatchedSkus?.includes("NEW-1"), "order with a SKU the site doesn't have is saved as unmatched");

// --- Guards ----------------------------------------------------------------------------------------
check((await api("/api/sync/products", { method: "POST", body: { products: [{ sku: "X", name: "X" }] } })).status === 401, "no key: 401");
check((await push([])).status === 400, "empty list: 400");
check((await api("/api/sync/products", { method: "POST", headers: key, body: { items: [] } })).status === 400, "wrong body shape: 400");

// --- Dry run, then the real push -------------------------------------------------------------------
const LIST = [
  { sku: "NT215-25", name: "NTAG215 sticker 25mm (name in BigSeller)", weightG: 999 },
  { sku: "nt215-25", name: "same SKU, other case" },
  { sku: "NT215-PK10", name: "NTAG215 pack of 10" },
  { sku: "NEW-1", name: "NFC Keychain Épée", weightG: 12.4, lengthCm: 10, widthCm: 0, heightCm: "2.5", imageUrl: "https://img.example.com/keychain.jpg" },
  { sku: "NT215-30", name: "NTAG215 sticker 30mm", variation: "30mm", parentSku: "nt215" },
  { sku: "RING-S", name: "NFC Ring S", variation: "S", parentSku: "RING", productName: "NFC Ring", imageUrl: "https://img.example.com/ring.jpg" },
  { sku: "RING-M", name: "NFC Ring M", parentSku: "RING", imageUrl: "https://img.example.com/ring.jpg" },
  { sku: "", name: "no sku" },
  { sku: "BAD-IMG", name: "bad image", imageUrl: "ftp://example.com/a.jpg" },
  { sku: "NO-NAME" },
  { sku: "BAD-W", name: "bad weight", weightG: -1 },
];
const before = await prisma.productVariant.count();
r = await push(LIST, "?dryRun=1");
check(r.status === 200 && r.data.dryRun === true, "dry run answers 200");
check(JSON.stringify(r.data.summary) === JSON.stringify({ created: 4, newProducts: 2, exists: 1, mapped: 1, failed: 5 }), "dry run summary", JSON.stringify(r.data.summary));
check((await prisma.productVariant.count()) === before && (await prisma.product.count()) === 1, "dry run saves nothing");
check((await prisma.setting.findUnique({ where: { key: "_last_product_sync_at" } })) === null, "dry run isn't recorded as a product sync");

r = await push(LIST);
check(r.status === 200 && r.data.dryRun === false, "push answers 200");
check(JSON.stringify(r.data.summary) === JSON.stringify({ created: 4, newProducts: 2, exists: 1, mapped: 1, failed: 5 }), "push summary", JSON.stringify(r.data.summary));
check(item(r, "NT215-25").result === "exists" && item(r, "NT215-25").productId === live.id, "known SKU: exists");
check(r.data.items[1].result === "error" && /Same SKU as item 0/.test(r.data.items[1].error), "same SKU twice (any case): error");
check(item(r, "NT215-PK10").result === "mapped", "mapped pack SKU: mapped, nothing created");
check(r.data.items[7].result === "error" && item(r, "BAD-IMG").result === "error" && item(r, "NO-NAME").result === "error" && item(r, "BAD-W").result === "error", "bad items: error each");
check((await prisma.productVariant.count({ where: { sku: { in: ["NT215-PK10", "BAD-IMG", "NO-NAME", "BAD-W"] } } })) === 0, "mapped and bad items create no variant");

// A known SKU is never changed.
const untouched = await prisma.productVariant.findUnique({ where: { id: liveVariant }, include: { product: true } });
check(untouched.weightG === null && untouched.product.name === "NTAG215 sticker" && Number(untouched.price) === 3, "known SKU keeps its name, price and weight");

// A product of its own.
const keychain = await productOf("NEW-1");
check(item(r, "NEW-1").result === "created" && item(r, "NEW-1").newProduct === true && item(r, "NEW-1").productId === keychain.id, "new SKU: created as a new product");
check(keychain.isActive === false && keychain.needsSetup === true, "new product is hidden and waits to be set up");
check(keychain.name === "NFC Keychain Épée" && keychain.slug === "nfc-keychain-epee" && keychain.parentSku === null, "name and page URL", keychain.slug);
const kv = keychain.variants[0];
check(kv.price === null && kv.variationName === null && kv.weightG === 12 && Number(kv.lengthCm) === 10 && kv.widthCm === null && Number(kv.heightCm) === 2.5, "variant: no price, weight and size saved, 0 = empty");
check(kv.inventory?.available === 0 && kv.inventory.syncedAt === null, "variant starts with stock 0");
check(keychain.images.length === 1 && keychain.images[0].url === "https://img.example.com/keychain.jpg", "image link saved as the first photo");
check(item(r, "NEW-1").linkedOrderItems === 1, "its saved order line is linked");
check((await prisma.marketplaceOrderItem.findFirst({ where: { sku: "NEW-1" } })).variantId === kv.id, "order line now points at the new variant");

// New options of one new product.
const ring = await productOf("RING-S");
check(ring.variants.length === 2 && ring.parentSku === "RING" && ring.isActive === false && ring.needsSetup, "items sharing a parent SKU: one hidden product, two variants");
check(ring.name === "NFC Ring" && ring.slug === "nfc-ring", "the product takes productName when it is sent", ring.name);
check(ring.variants[0].variationName === "S" && ring.variants[1].variationName === "NFC Ring M", "option name: variation, else the item's name");
check(ring.images.length === 1, "the same image link is saved once");
check(r.data.summary.newProducts === 2 && item(r, "RING-M").productId === ring.id, "both ring SKUs report the same product");

// A new option of a product already on sale.
const sticker = await productOf("NT215-30");
check(sticker.id === live.id && item(r, "NT215-30").newProduct === false, "parent SKU of an existing product (any case): added to it as a variant");
check(sticker.isActive === true && sticker.needsSetup === true && sticker.variants.length === 2, "that product stays on sale and is flagged");
check(sticker.variants[1].price === null && sticker.variants[1].variationName === "30mm", "the new variant has no price");

// --- The shop ---------------------------------------------------------------------------------------
r = await api("/api/products");
check(r.data.total === 1 && r.data.items[0].id === live.id, "shop lists only the product on sale");
check((await api(`/api/products/${keychain.slug}`)).status === 404, "hidden product's page: 404");
r = await api("/api/products/ntag215-sticker");
const v30 = r.data.variants.find((v) => v.sku === "NT215-30");
check(r.status === 200 && v30.price === null && v30.tiers.length === 0 && r.data.minPrice === 3, "unpriced new variant can't be bought and doesn't change the price shown");
r = await api("/api/checkout/quote", { method: "POST", body: { items: [{ variantId: kv.id, qty: 1 }] } });
check(r.data.ok === false && r.data.lines[0].problem === "unavailable", "the cart marks a hidden, unpriced product unavailable", r.data.lines?.[0]?.problem);

// --- Pushing again ----------------------------------------------------------------------------------
r = await push(LIST);
check(JSON.stringify(r.data.summary) === JSON.stringify({ created: 0, newProducts: 0, exists: 5, mapped: 1, failed: 5 }), "the same list again creates nothing", JSON.stringify(r.data.summary));
r = await push([{ sku: "NEW-2", name: "NFC Keychain Épée" }, { sku: "汉字", name: "汉字" }]);
check((await productOf("NEW-2")).slug === "nfc-keychain-epee-2", "same name as another product: its own page URL");
check(item(r, "汉字").result === "created" && (await productOf("汉字")).slug === "product", "a name with no letters still gets a page URL");

// --- Stock and status -------------------------------------------------------------------------------
r = await api("/api/sync/stock", { method: "POST", headers: key, body: { items: [{ sku: "NEW-1", qty: 40 }] } });
check(r.data.summary?.updated === 1 && (await prisma.inventory.findUnique({ where: { variantId: kv.id } })).available === 40, "a stock push now finds the new SKU");
r = await api("/api/sync/status", { headers: key });
check(r.data.productsToSetUp === 5 && r.data.lastProductSyncAt != null, "status: products waiting and the last product sync", `${r.data.productsToSetUp}`);
check(!r.data.platforms.find((p) => p.platform === "lazada").unmatchedSkus.some((u) => u.sku === "NEW-1"), "status: NEW-1 is no longer an unmatched SKU");

// --- Admin ------------------------------------------------------------------------------------------
check((await api("/api/admin/products/setup-count")).status === 401, "admin routes need a login");
check((await api("/api/auth/login", { method: "POST", body: { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD } })).status === 200, "admin login");
check((await api("/api/admin/products/setup-count")).data.count === 5, "setup count");
r = await api("/api/admin/products");
const row = (id) => r.data.find((p) => p.id === id);
check(row(keychain.id).needsSetup && !row(keychain.id).isActive && row(keychain.id).unpricedSkus.join() === "NEW-1" && row(keychain.id).image === "https://img.example.com/keychain.jpg", "product list row: waiting, hidden, unpriced SKU, photo");
check(row(live.id).needsSetup && row(live.id).isActive && row(live.id).unpricedSkus.join() === "NT215-30" && row(live.id).skus.length === 2, "product list row of the product on sale: its new SKU has no price");

// Save while hidden, without a price: allowed, still waiting.
let form = (await api(`/api/admin/products/${keychain.id}`)).data;
check(form.needsSetup === true && form.variants[0].price === null, "product form loads the waiting product");
r = await api(`/api/admin/products/${keychain.id}`, { method: "PUT", body: { ...form, description: "Draft text" } });
check(r.status === 200 && r.data.needsSetup === true && r.data.description === "Draft text", "saved hidden without a price: still waiting");
check((await prisma.inventory.findUnique({ where: { variantId: kv.id } })).available === 40, "saving the form keeps the stock it showed");
// Show on shop without a price: refused.
r = await api(`/api/admin/products/${keychain.id}`, { method: "PUT", body: { ...r.data, isActive: true } });
check(r.status === 400 && r.data.fields?.["variants.0.price"], "show on shop without a price: refused", JSON.stringify(r.data.fields));
// With a price: on sale, and off the list.
form = (await api(`/api/admin/products/${keychain.id}`)).data;
r = await api(`/api/admin/products/${keychain.id}`, { method: "PUT", body: { ...form, isActive: true, variants: [{ ...form.variants[0], price: 12.9 }] } });
check(r.status === 200 && r.data.needsSetup === false && r.data.isActive === true, "price added and shown on shop: no longer waiting");
check((await api(`/api/products/${keychain.slug}`)).status === 200, "it is now on the shop");

// The product on sale: price its new variant.
form = (await api(`/api/admin/products/${live.id}`)).data;
r = await api(`/api/admin/products/${live.id}`, { method: "PUT", body: form });
check(r.status === 400 && r.data.fields?.["variants.1.price"], "product on sale: saving needs the new variant's price");
r = await api(`/api/admin/products/${live.id}`, { method: "PUT", body: { ...form, variants: form.variants.map((v) => ({ ...v, price: v.price ?? 3.5 })) } });
check(r.status === 200 && r.data.needsSetup === false, "new variant priced: no longer waiting");

// Not for the website.
r = await api(`/api/admin/products/${ring.id}/setup-done`, { method: "POST" });
const ringAfter = await prisma.product.findUnique({ where: { id: ring.id } });
check(r.status === 200 && ringAfter.needsSetup === false && ringAfter.isActive === false, "not for the website: off the list, still hidden");
check((await api("/api/admin/products/999999/setup-done", { method: "POST" })).status === 404, "unknown product: 404");
check((await api("/api/admin/products/setup-count")).data.count === 2, "setup count after setting up three");
r = await push([{ sku: "RING-S", name: "NFC Ring S", parentSku: "RING" }]);
check(item(r, "RING-S").result === "exists" && (await prisma.product.findUnique({ where: { id: ring.id } })).needsSetup === false, "a dismissed product isn't flagged again by the next push");

// A new hidden product by hand may also wait without a price.
r = await api("/api/admin/products", { method: "POST", body: { name: "Hand made draft", isActive: false, variants: [{ sku: "HAND-1", price: "" }] } });
check(r.status === 201 && r.data.needsSetup === false, "hand-made hidden product without a price is allowed and isn't flagged");
r = await api("/api/admin/products", { method: "POST", body: { name: "Hand made live", variants: [{ sku: "HAND-2", price: "" }] } });
check(r.status === 400 && r.data.fields?.["variants.0.price"], "hand-made product shown on shop still needs a price");

server.close();
await prisma.$disconnect();
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
