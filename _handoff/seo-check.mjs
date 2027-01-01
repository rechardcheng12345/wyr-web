// Checks the search titles and descriptions, the category intros, the privacy wording and the sitemap dates.
// No database: Prisma's models are replaced with made-up rows, and DB_HOST points at nothing in case one isn't.
//
// Usage: node _handoff/seo-check.mjs      (run `npm run build -w client` first, for client/dist-ssr)
import assert from "node:assert/strict";

Object.assign(process.env, { DB_HOST: "127.0.0.1", DB_PORT: "1", DB_USER: "none", DB_PASSWORD: "", DB_NAME: "none", PUBLIC_BASE_URL: "https://shop.test" });
const { prisma } = await import("../server/src/db.js");
const { createSeo } = await import("../server/src/seo.js");
const titles = await import("../client/src/lib/titles.js");
const { CATEGORY_INTROS } = await import("../client/src/lib/category-intros.js");
const { render } = await import("../client/dist-ssr/entry-server.js");

const day = (d) => new Date(`${d}T10:00:00Z`);
const categories = [
  { id: 1, slug: "nfc-tags", name: "NFC Tags & Stickers" },
  { id: 2, slug: "uhf-rfid-tags", name: "UHF RFID Tags" },
  { id: 3, slug: "readers-writers", name: "Readers, Writers & Scanners" },
  { id: 4, slug: "card-printers", name: "Card Printers & Supplies" },
  { id: 5, slug: "smart-home", name: "Smart Home & Networking" },
].map((c) => ({ ...c, _count: { products: c.id === 1 ? 30 : 1 } }));
const products = [
  { slug: "a", categoryId: 1, createdAt: day("2026-10-12") },
  { slug: "b", categoryId: 1, createdAt: day("2026-11-20") },
  { slug: "c", categoryId: 2, createdAt: day("2026-12-25") },
  { slug: "d", categoryId: 3, createdAt: null },
];
prisma.product = { findMany: async () => products, count: async () => 34 };
prisma.category = { findMany: async () => categories, findUnique: async ({ where }) => categories.find((c) => c.slug === where.slug) ?? null };

const seo = createSeo(new URL("../client/dist", import.meta.url).pathname.replace(/^\/([A-Z]:)/i, "$1").replace(/%20/g, " "));
function call(handler, url) {
  const u = new URL(url, "https://shop.test");
  return new Promise((resolve, reject) => {
    const res = { status: () => res, type: () => res, set: () => res, send: resolve };
    handler({ method: "GET", path: u.pathname, originalUrl: url, query: Object.fromEntries(u.searchParams), protocol: "https", get: () => "shop.test" }, res, reject);
  });
}
const unescape = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const silent = console.error;
async function head(url) {
  console.error = () => {}; // The page body isn't rendered here (no product data), and says so.
  const html = await call(seo.renderPage, url).finally(() => (console.error = silent));
  return { title: unescape(html.match(/<title>(.*?)<\/title>/)[1]), description: unescape(html.match(/<meta name="description" content="(.*?)"/)[1]) };
}

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (err) {
    failures++;
    console.log(`FAIL  ${name}\n      ${err.message.split("\n").slice(0, 12).join("\n      ")}`);
  }
}

await check("home: same title and description on the server and in the browser, within length", async () => {
  const h = await head("/");
  assert.deepEqual(h, { title: titles.HOME_TITLE, description: titles.HOME_DESCRIPTION });
  assert.ok(h.title.length <= 60 && h.description.length <= 160, `${h.title.length} / ${h.description.length}`);
  console.log(`      ${h.title} (${h.title.length})\n      ${h.description} (${h.description.length})`);
});
for (const c of categories) {
  await check(`${c.slug}: same on the server and in the browser, within length; page 2 differs`, async () => {
    const url = `/products?category=${c.slug}`;
    const h = await head(url);
    assert.deepEqual(h, { title: titles.listTitle(c, 1), description: titles.listDescription(c, 1) });
    assert.ok(h.title.length <= 60 && h.description.length <= 160, `${h.title.length} / ${h.description.length}`);
    assert.match(h.title, /Malaysia/);
    if (c.id === 1) assert.deepEqual(await head(`${url}&page=2`), { title: `${c.name} · Page 2 · WYR Technology`, description: titles.listDescription(c, 2) });
    console.log(`      ${h.title} (${h.title.length})\n      ${h.description} (${h.description.length})`);
  });
}
await check("all products: unchanged", async () => assert.deepEqual(await head("/products"), { title: titles.listTitle(), description: titles.listDescription() }));

const site = { whatsappNumber: null, bulkQuoteMinQty: 50, shopeeUrl: null, shipping: null, minOrderSubtotalRm: null, welcomeVoucher: null };
const load = { site: () => site, categories: () => categories.map((c) => ({ ...c, productCount: 1 })), products: () => ({ items: [], total: 0, page: 1, pageSize: 24 }), product: () => null };
const text = async (url) => unescape((await render(url, load)).html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'")).replace(/\s+/g, " ");
await check("category intros are in the server-rendered page, on page 1 only and not in searches", async () => {
  for (const [slug, intro] of Object.entries(CATEGORY_INTROS)) {
    const sentences = intro.match(/[.?](\s|$)/g).length;
    assert.ok(sentences >= 2 && sentences <= 4, `${slug}: ${sentences} sentences`);
    assert.ok((await text(`/products?category=${slug}`)).includes(intro), slug);
    for (const more of ["&page=2", "&q=ntag"]) assert.ok(!(await text(`/products?category=${slug}${more}`)).includes(intro), slug + more);
  }
});
await check("privacy policy says what Google Analytics receives", async () => {
  const page = await text("/privacy");
  for (const part of ["products you view", "add to your cart", "order number", "order total", "WhatsApp", "never send it your name, email, phone number or address", "Last updated 1 January 2027"]) assert.ok(page.includes(part), part);
  assert.ok((await text("/terms")).includes("Last updated 11 November 2026"));
});
await check("sitemap: dates per product, newest per category, newest overall for static pages", async () => {
  const xml = await call(seo.sitemap, "/sitemap.xml");
  const dates = Object.fromEntries([...xml.matchAll(/<url><loc>https:\/\/shop\.test(.*?)<\/loc>(?:<lastmod>(.*?)<\/lastmod>)?<\/url>/g)].map((m) => [unescape(m[1]), m[2]]));
  assert.equal(Object.keys(dates).length, xml.match(/<url>/g).length);
  const expected = { "/": "2026-12-25", "/privacy": "2026-12-25", "/products?page=2": "2026-12-25", "/products?category=nfc-tags": "2026-11-20", "/products?category=nfc-tags&page=2": "2026-11-20", "/products?category=readers-writers": undefined, "/products/a": "2026-10-12", "/products/d": undefined };
  for (const [url, date] of Object.entries(expected)) {
    assert.ok(url in dates, url);
    assert.equal(dates[url], date, url);
  }
});
console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
