// Checks the GA4 events of client/src/lib/analytics.js in headless Chrome, against the built client
// (client/dist and client/dist-ssr, so run `npm run build -w client` first). Public pages are server-rendered
// and hydrated as in production. Every /api call is answered here with made-up data and window.gtag is a
// recorder: no API server, no database, nothing reaches Google. Nothing to install.
//
// Usage: node _handoff/analytics-e2e.mjs      (CHROME=<path to chrome> if it isn't in the usual place)
// Uses a Chrome profile of its own in the temp folder (wyr-ga-test-profile), in incognito mode.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "client", "dist");
const { render } = await import(pathToFileURL(path.join(root, "client", "dist-ssr", "entry-server.js")).href);
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Made-up shop

const tiers = [{ minQty: 1, unitPrice: 1.5 }, { minQty: 10, unitPrice: 1.3 }];
const product = {
  id: 1, slug: "ntag215", name: "NTAG215 raw name", displayName: "NTAG215 Sticker", parentSku: "NT", description: "x", productType: "physical",
  category: null, minPrice: 1.5, maxPrice: 2, sold: 0, images: [], faqs: [], related: [],
  variants: [
    { id: 11, sku: "NT-W", name: "White", price: 1.5, specialPrice: null, stock: 100, minQty: 1, tiers, quickQtys: [10] },
    { id: 12, sku: "NT-B", name: "Black", price: 2, specialPrice: null, stock: 100, minQty: 1, tiers: [{ minQty: 1, unitPrice: 2 }], quickQtys: [] },
  ],
  bulkQuote: { minQty: 50, whatsappNumber: "60100000000" },
  marketplaces: [{ platform: "shopee", url: "https://shopee.com.my/product/1/2" }, { platform: "lazada", url: "https://www.lazada.com.my/products/i1.html" }],
};
// One of the products with a Bahasa Malaysia page (client/src/lib/locales.js).
const MS_SLUG = "nfc-ntag-213-215-sticker-labels-13-56mhz-programmable-rfid-tag-for-name-card";
const msProduct = { ...product, id: 2, slug: MS_SLUG, displayName: "NTAG213 Sticker" };
const productBySlug = (slug) => (slug === MS_SLUG ? msProduct : product);
const site = { whatsappNumber: "60100000000", bulkQuoteMinQty: 50, shopeeUrl: "https://shopee.com.my/wyr", shipping: null, minOrderSubtotalRm: null, welcomeVoucher: null };
const BUYER = { name: "Secret Buyer", phone: "0123456789", addressLine: "1 Secret Street", postcode: "50000", city: "Kuala Lumpur", state: "Selangor" };
const makeOrder = (orderNo, extra) => ({
  orderNo, status: "paid", createdAt: new Date().toISOString(), paidAt: new Date().toISOString(), expiresAt: null, email: "secret@example.com",
  items: [{ variantId: 11, sku: "NT-W", productName: "NTAG215 Sticker", productSlug: "ntag215", variantName: "White", qty: 10, unitPrice: 1.3, lineTotal: 13 }],
  subtotal: 13, voucherCode: null, discount: 0, shippingFee: 6, total: 19, shipping: BUYER, payment: { status: "paid" }, ...extra,
});
const orders = {
  "WYR-NEW": makeOrder("WYR-NEW", { status: "pending_payment", paidAt: null }),
  "WYR-OLD": makeOrder("WYR-OLD", { paidAt: new Date(Date.now() - 3 * 86400_000).toISOString() }),
  "WYR-CANCELLED": makeOrder("WYR-CANCELLED", { status: "cancelled", paidAt: null }),
  "WYR-VOID": makeOrder("WYR-VOID", { status: "voided" }),
  "WYR-NOGA": makeOrder("WYR-NOGA"),
};

function api(url, body) {
  if (url.pathname === "/api/site") return site;
  if (url.pathname === "/api/products/ntag215" || url.pathname === `/api/products/${MS_SLUG}`) return productBySlug(url.pathname.split("/").pop());
  if (url.pathname === "/api/products") return { items: [], total: 0, page: 1, pageSize: 24 };
  if (url.pathname.startsWith("/api/orders/")) return orders[url.pathname.split("/")[3]] ?? null;
  if (url.pathname === "/api/checkout/quote") {
    const lines = body.items.map(({ variantId, qty }) => {
      const v = product.variants.find((x) => x.id === variantId);
      const unit = Math.round(v.tiers.filter((t) => qty >= t.minQty).at(-1).unitPrice * 100);
      return { variantId, sku: v.sku, productName: product.displayName, variantName: v.name, qty, unitPriceCents: unit, baseUnitPriceCents: v.tiers[0].unitPrice * 100, lineTotalCents: unit * qty, tiers: v.tiers.map((t) => ({ minQty: t.minQty, unitPriceCents: t.unitPrice * 100 })), stock: 100, minQty: 1, problem: null };
    });
    return { ok: true, lines, subtotalCents: lines.reduce((s, l) => s + l.lineTotalCents, 0) };
  }
  return null;
}

const invoiceRequests = [];
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.endsWith("/invoice.pdf")) {
    invoiceRequests.push(req.url);
    res.writeHead(200, { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="invoice.pdf"' }).end("%PDF-1.4");
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    let text = "";
    for await (const chunk of req) text += chunk;
    const data = api(url, text ? JSON.parse(text) : null);
    res.writeHead(data ? 200 : 404, { "Content-Type": "application/json" }).end(JSON.stringify(data ?? { error: "Not found" }));
    return;
  }
  const file = path.join(dist, url.pathname);
  if (url.pathname !== "/" && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(fs.readFileSync(file));
    return;
  }
  let html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  if (url.pathname.startsWith("/ms/")) html = html.replace('<html lang="en">', '<html lang="ms">');
  if (/^\/(contact|(ms\/)?products\/[^/]+)$/.test(url.pathname)) {
    const out = await render(req.url, { site: () => site, product: productBySlug, products: () => null, categories: () => [] });
    html = html.replace('<div id="root"></div>', () => `<div id="root">${out.html}</div><script>window.__WYR_STATE__=${JSON.stringify(out.state).replace(/</g, "\\u003c")}</script>`);
  }
  res.writeHead(200, { "Content-Type": "text/html" }).end(html);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

// ---------------------------------------------------------------------------
// Just enough of a browser driver over the DevTools protocol

const chrome = spawn(
  CHROME,
  ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${path.join(os.tmpdir(), "wyr-ga-test-profile")}`, "--no-first-run", "--disable-extensions", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank"],
  { stdio: ["ignore", "ignore", "pipe"] },
);
const wsUrl = await new Promise((resolve, reject) => {
  let log = "";
  chrome.on("error", reject);
  chrome.on("exit", () => reject(new Error(`Chrome stopped: ${log}`)));
  chrome.stderr.on("data", (d) => {
    log += d;
    const m = log.match(/listening on (ws:\S+)/);
    if (m) resolve(m[1]);
  });
});
const ws = new WebSocket(wsUrl);
await new Promise((r) => (ws.onopen = r));
const waiting = new Map();
const tabs = new Map();
let lastId = 0;
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) {
    const { resolve, reject } = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) reject(new Error(m.error.message));
    else resolve(m.result);
  } else if (m.method === "Runtime.exceptionThrown") {
    tabs.get(m.sessionId)?.errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  }
};
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    waiting.set(++lastId, { resolve, reject });
    ws.send(JSON.stringify({ id: lastId, method, params, sessionId }));
  });
async function until(test, what) {
  for (const end = Date.now() + 8000; Date.now() < end; await sleep(50)) if (await test().catch(() => false)) return;
  throw new Error(`Timed out waiting for ${what}`);
}
const { browserContextId } = await send("Target.createBrowserContext");
await send("Browser.setDownloadBehavior", { behavior: "deny", browserContextId });

async function newPage({ gtag = true } = {}) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const call = (method, params) => send(method, params, sessionId);
  const page = {
    errors: [],
    async evaluate(fn, ...args) {
      const r = await call("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async open(url, selector) {
      await page.evaluate(() => void (window.__leaving = true));
      await call("Page.navigate", { url: BASE + url });
      await until(() => page.evaluate(() => !window.__leaving && document.readyState === "complete"), url);
      await page.waitFor(selector);
      await sleep(200);
    },
    waitFor: (sel) => until(() => page.evaluate((s) => !!document.querySelector(s), sel), sel),
    click: (sel, n = 0) => page.evaluate((s, i) => document.querySelectorAll(s)[i].click(), sel, n),
    async type(sel, text) {
      await page.evaluate((s) => document.querySelector(s).focus(), sel);
      await call("Input.insertText", { text });
    },
    select: (sel, value) =>
      page.evaluate((s, v) => {
        const el = document.querySelector(s);
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, v);
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }, sel, value),
  };
  tabs.set(sessionId, page);
  await Promise.all([call("Page.enable"), call("Runtime.enable")]);
  await call("Page.addScriptToEvaluateOnNewDocument", {
    source: `(${(withGtag) => {
      window.__ga = [];
      if (withGtag) window.gtag = (...args) => window.__ga.push(args);
      window.open = () => null;
      // Keep link clicks on this page; the listener under test runs in the capture phase, before this.
      document.addEventListener("click", (e) => e.target.closest?.('a[target="_blank"]') && e.preventDefault());
    }})(${gtag})`,
  });
  return page;
}

// ---------------------------------------------------------------------------
// Checks

const everything = [];
let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (err) {
    failures++;
    console.log(`FAIL  ${name}\n      ${err.message.split("\n").slice(0, 14).join("\n      ")}`);
  }
}
const events = async (page, name) => {
  const all = (await page.evaluate(() => window.__ga)).filter((a) => a[0] === "event").map(([, n, p]) => ({ name: n, ...p }));
  everything.push(...all);
  return name ? all.filter((e) => e.name === name) : all;
};

const page = await newPage();
await check("view_item fires once after hydration, and not again when options are picked", async () => {
  await page.open("/products/ntag215", "[data-testid=variant-option]");
  await page.click("[data-testid=variant-option]", 1);
  await sleep(50);
  await page.click("[data-testid=variant-option]", 0);
  await sleep(100);
  assert.deepEqual(await events(page), [{ name: "view_item", currency: "MYR", value: 1.5, items: [{ item_id: "NT", item_name: "NTAG215 Sticker", price: 1.5, quantity: 1 }] }]);
});
await check("add_to_cart carries the tier price and quantity", async () => {
  await page.click("[data-testid=quick-10]");
  await sleep(50);
  await page.click("[data-testid=add-to-cart]");
  await sleep(100);
  assert.deepEqual(await events(page, "add_to_cart"), [{ name: "add_to_cart", currency: "MYR", value: 13, items: [{ item_id: "NT-W", item_name: "NTAG215 Sticker", item_variant: "White", price: 1.3, quantity: 10 }] }]);
});
await check("marketplace links: platform and item name; store link without an item", async () => {
  for (const sel of ['[data-testid=marketplace-box] a[href*="shopee"]', '[data-testid=marketplace-box] a[href*="lazada"]', 'footer a[href*="shopee"]']) await page.click(sel);
  assert.deepEqual(await events(page, "marketplace_click"), [
    { name: "marketplace_click", platform: "shopee", item_name: "NTAG215 Sticker" },
    { name: "marketplace_click", platform: "lazada", item_name: "NTAG215 Sticker" },
    { name: "marketplace_click", platform: "shopee" },
  ]);
});
await check("TikTok Shop links count; TikTok profiles and other links don't", async () => {
  await page.evaluate(() => {
    window.__ga.length = 0;
    for (const href of ["https://shop-my.tiktok.com/view/product/1", "https://www.tiktok.com/view/product/1", "https://www.tiktok.com/@wyr", "https://notshopee.com.my/x"]) {
      const a = Object.assign(document.createElement("a"), { href, target: "_blank" });
      document.body.append(a);
      a.click();
      a.remove();
    }
  });
  assert.deepEqual((await events(page)).map((e) => e.platform), ["tiktok_shop", "tiktok_shop"]);
});
await check("WhatsApp link and contact form each send one generate_lead", async () => {
  await page.evaluate(() => void (window.__ga.length = 0));
  await page.click('footer a[href*="wa.me"]');
  assert.deepEqual(await events(page), [{ name: "generate_lead", method: "whatsapp" }]);
  await page.open("/contact", "form textarea");
  await page.type('input[autocomplete="name"]', BUYER.name);
  await page.type("form textarea", BUYER.addressLine);
  await page.click("main button[type=submit]");
  await sleep(100);
  assert.deepEqual(await events(page), [{ name: "generate_lead", method: "whatsapp" }]);
});
await check("bulk order card: WhatsApp click says bulk_whatsapp and the item; the plain link still says whatsapp", async () => {
  await page.open("/products/ntag215", "[data-testid=bulk-order-card]");
  await page.evaluate(() => void (window.__ga.length = 0));
  const link = '[data-testid=bulk-order-card] a[href*="wa.me"]';
  assert.equal(await page.evaluate((s) => new URL(document.querySelector(s).href).searchParams.get("text"), link), "Hi WYR Technology, I'm enquiring about a bulk / business order for: NTAG215 Sticker. Could we discuss quantity and availability?");
  await page.click(link);
  await page.click('footer a[href*="wa.me"]');
  assert.deepEqual(await events(page), [{ name: "generate_lead", method: "bulk_whatsapp", item_name: "NTAG215 Sticker" }, { name: "generate_lead", method: "whatsapp" }]);
});
await check("bulk enquiry form: filled in from the product page, sends one bulk_form lead", async () => {
  await page.click('[data-testid=bulk-order-card] a[href^="/contact"]');
  await page.waitFor("form textarea");
  const form = () => page.evaluate(() => [document.querySelector("form select").value, document.querySelector("form textarea").value]);
  const filled = ["Bulk / business quote", "Hi WYR Technology, I'd like to enquire about a bulk / business order for NTAG215 Sticker."];
  assert.deepEqual(await form(), filled);
  await page.open("/contact?topic=bulk&product=NTAG215%20Sticker", "form textarea"); // The same from the server.
  assert.deepEqual(await form(), filled);
  await page.type('input[autocomplete="name"]', BUYER.name);
  await page.click("main button[type=submit]");
  await sleep(100);
  assert.deepEqual(await events(page), [{ name: "generate_lead", method: "bulk_form" }]);
});
await check("contact page: bulk card opens the form on the bulk topic and has its own WhatsApp lead; no Shopee pitch", async () => {
  await page.open("/contact", "[data-testid=contact-bulk]");
  await page.click('[data-testid=contact-bulk] a[href="#enquiry"]');
  await sleep(50);
  assert.deepEqual(await page.evaluate(() => [document.querySelector("form select").value, document.activeElement.autocomplete, document.querySelector("form textarea").value]), ["Bulk / business quote", "name", ""]);
  await page.click('[data-testid=contact-bulk] a[href*="wa.me"]');
  assert.deepEqual(await events(page), [{ name: "generate_lead", method: "bulk_whatsapp" }]);
  assert.equal(await page.evaluate(() => /shopee|voucher/i.test(document.querySelector("main").innerText)), false);
});
await check("Malay product page: hydrates in Malay, tracks the same item, and the switcher changes language and <html lang>", async () => {
  await page.open(`/ms/products/${MS_SLUG}`, "[data-testid=ms-description]");
  assert.deepEqual((await events(page)).map((e) => [e.name, e.items[0].item_name]), [["view_item", "NTAG213 Sticker"]]);
  const state = () => page.evaluate(() => [location.pathname, document.documentElement.lang, document.querySelector("[data-testid=bulk-order-card] h2").innerText]);
  const ms = [`/ms/products/${MS_SLUG}`, "ms", "Pesanan pukal / perniagaan? Hubungi penjual terus"];
  assert.deepEqual(await state(), ms);
  await page.click("[data-testid=language-switcher] a[hreflang=en]");
  await sleep(100);
  assert.deepEqual(await state(), [`/products/${MS_SLUG}`, "en", "Bulk / business order? Talk to the seller directly"]);
  await page.click("[data-testid=language-switcher] a[hreflang=ms]");
  await sleep(100);
  assert.deepEqual(await state(), ms);
  await page.evaluate(() => void (window.__ga.length = 0));
  await page.click('[data-testid=bulk-order-card] a[href*="wa.me"]');
  assert.deepEqual(await events(page), [{ name: "generate_lead", method: "bulk_whatsapp", item_name: "NTAG213 Sticker" }]);
});
await check("in-app, the trading category list goes to /trading-tools", async () => {
  await page.open("/products?category=trading-ea-indicators", "[data-testid=trading-intro]");
  assert.equal(await page.evaluate(() => location.pathname + location.search), "/trading-tools");
});
await check("begin_checkout fires once with the cart, also while the form is filled in", async () => {
  await page.open("/checkout", "[data-testid=place-order]");
  await page.type("input[name=name]", BUYER.name);
  await page.select("select[name=state]", BUYER.state);
  await sleep(400);
  const sent = await events(page);
  assert.deepEqual(sent.map((e) => [e.name, e.currency, e.value]), [["begin_checkout", "MYR", 13]]);
  assert.deepEqual({ ...sent[0].items[0], item_name: undefined }, { item_id: "NT-W", item_name: undefined, item_variant: "White", price: 1.3, quantity: 10 });
});
await page.evaluate((nos) => void localStorage.setItem("wyr.orderEmails.v1", JSON.stringify(Object.fromEntries(nos.map((n) => [n, "secret@example.com"])))), Object.keys(orders));
await check("purchase waits for the server's paid status, whatever the return URL says", async () => {
  await page.open("/orders/WYR-NEW?payment=1", "[data-testid=order-status-confirming]");
  await sleep(2500);
  assert.deepEqual(await events(page), []);
  orders["WYR-NEW"] = makeOrder("WYR-NEW");
  await page.waitFor("[data-testid=order-status-paid]");
  await sleep(200);
  assert.deepEqual(await events(page), [
    { name: "purchase", transaction_id: "WYR-NEW", currency: "MYR", value: 19, shipping: 6, items: [{ item_id: "NT-W", item_name: "NTAG215 Sticker", item_variant: "White", price: 1.3, quantity: 10 }] },
  ]);
});
await check("the invoice downloads, and no link on the order page carries the buyer's email", async () => {
  // Google Analytics' own "file downloads" and "outbound clicks" record the address of clicked links.
  assert.deepEqual(await page.evaluate(() => [...document.links].map((a) => a.href).filter((h) => /secret|email=/i.test(h))), []);
  await page.click("[data-testid=download-invoice]");
  await until(async () => invoiceRequests.length > 0, "the invoice request");
  assert.deepEqual(invoiceRequests, ["/api/orders/WYR-NEW/invoice.pdf?email=secret%40example.com"]);
  assert.match(await page.evaluate(() => location.pathname), /^\/orders\/WYR-NEW$/);
});
await check("purchase isn't repeated on reload, in a new tab or once shipped", async () => {
  await page.open("/orders/WYR-NEW?payment=1", "[data-testid=order-status-paid]");
  assert.deepEqual(await events(page), []);
  orders["WYR-NEW"] = makeOrder("WYR-NEW", { status: "shipped" });
  const tab = await newPage();
  await tab.open("/orders/WYR-NEW", "[data-testid=order-status-shipped]");
  assert.deepEqual(await events(tab), []);
});
await check("old, cancelled and voided orders send no purchase", async () => {
  for (const [no, status] of [["WYR-OLD", "paid"], ["WYR-CANCELLED", "cancelled"], ["WYR-VOID", "voided"]]) {
    await page.open(`/orders/${no}`, `[data-testid=order-status-${status}]`);
    assert.deepEqual(await events(page), [], no);
  }
});
await check("pages work without gtag, and an unsent purchase isn't marked as sent", async () => {
  const bare = await newPage({ gtag: false });
  await bare.open("/products/ntag215", "[data-testid=variant-option]");
  await bare.open("/orders/WYR-NOGA", "[data-testid=order-status-paid]");
  assert.equal(await bare.evaluate(() => localStorage.getItem("wyr.gaPurchase.WYR-NOGA")), null);
  assert.deepEqual(bare.errors, []);
});
await check("no buyer details in any event, no page or hydration errors", async () => {
  assert.ok(everything.length > 10);
  const text = JSON.stringify(everything).toLowerCase();
  for (const secret of ["secret", BUYER.phone, BUYER.postcode, BUYER.state.toLowerCase()]) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(page.errors, []);
});

const closed = new Promise((r) => chrome.once("exit", r));
send("Browser.close").catch(() => {});
await Promise.race([closed, sleep(5000)]);
server.close();
console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
