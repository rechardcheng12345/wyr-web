// Checks the search titles and descriptions, the category intros, the privacy wording, the sitemap and its dates,
// the phone number's format, the 301 redirects, the separate Trading Tools section and the Bahasa Malaysia (/ms/) pages.
// No database: Prisma's models are replaced with made-up rows, and DB_HOST points at nothing in case one isn't.
//
// Usage: node _handoff/seo-check.mjs      (run `npm run build -w client` first, for client/dist-ssr)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

Object.assign(process.env, { DB_HOST: "127.0.0.1", DB_PORT: "1", DB_USER: "none", DB_PASSWORD: "", DB_NAME: "none", PUBLIC_BASE_URL: "https://shop.test" });
const { prisma } = await import("../server/src/db.js");
const { createSeo } = await import("../server/src/seo.js");
const titles = await import("../client/src/lib/titles.js");
const { CATEGORY_INTROS } = await import("../client/src/lib/category-intros.js");
const { render } = await import("../client/dist-ssr/entry-server.js");
const { listProducts } = await import("../server/src/routes/products.js");
const { MS_CATEGORY_SLUGS, MS_PRODUCT_SLUGS } = await import("../client/src/lib/locales.js");
const { MS_CATEGORIES, MS_HOME_META, MS_PRODUCTS, MS_UI } = await import("../client/src/lib/ms-content.js");

const day = (d) => new Date(`${d}T10:00:00Z`);
const categories = [
  { id: 1, slug: "nfc-tags", name: "NFC Tags & Stickers" },
  { id: 2, slug: "uhf-rfid-tags", name: "UHF RFID Tags" },
  { id: 3, slug: "readers-writers", name: "Readers, Writers & Scanners" },
  { id: 4, slug: "card-printers", name: "Card Printers & Supplies" },
  { id: 5, slug: "smart-home", name: "Smart Home & Networking" },
  { id: 19, slug: "trading-ea-indicators", name: "Trading EA & Indicators" },
];
const TRADING = categories.at(-1);
const shopCategories = categories.filter((c) => c !== TRADING);

const money = (n) => ({ toNumber: () => n });
let nextId = 0;
/** A product row as Prisma returns it with every relation included. */
function row(slug, categoryId, createdAt, extra = {}) {
  const id = ++nextId;
  const variant = (n, name, available) => ({
    id: id * 10 + n, sku: `SKU-${id}-${n}`, variationName: name, price: money(4), specialPrice: null, quickQtys: [10, 50], weightG: null,
    inventory: { available, reserved: 0, safetyBuffer: 0 }, priceTiers: [{ minQty: 10, unitPrice: money(3.5), price: money(3.5) }],
  });
  const c = categories.find((x) => x.id === categoryId);
  return {
    id, slug, name: `Item ${id} raw | NTAG`, displayName: `Item ${id}`, parentSku: null, categoryId, createdAt, isActive: true, showOnGoogle: true, productType: "physical",
    description: `English description of item ${id}.`, category: c ? { name: c.name, slug: c.slug } : null, soldBase: 1250,
    images: [{ url: `/uploads/${id}-1.jpg`, variantId: null }, { url: `/uploads/${id}-2.jpg`, variantId: null }],
    marketplaceListings: [{ platform: "shopee", url: "https://shopee.com.my/product/1/2", externalItemId: "2" }],
    // One variant shows its price table at once; two show the option picker, with one sold out.
    variants: id % 2 ? [variant(1, null, 500)] : [variant(1, "Alpha", 500), variant(2, "Beta", 0)],
    faqs: [{ question: `English question ${id}?`, answer: "English answer." }], ...extra,
  };
}
const MS_CATEGORY_OF = (slug) => (/^(usb|wyr)-/.test(slug) ? 3 : /^uhf-/.test(slug) ? 2 : 1);
const products = [
  row("a", 1, day("2026-10-12")),
  row("b", 1, day("2026-11-20")),
  row("c", 2, day("2026-12-25")),
  row("d", 5, null),
  row("printer", 4, day("2026-10-01")),
  row("no-category", null, day("2026-10-02")),
  ...MS_PRODUCT_SLUGS.map((slug) => row(slug, MS_CATEGORY_OF(slug), day("2026-09-01"))),
  ...Array.from({ length: 24 }, (_, i) => row(`tag-${i}`, 1, day("2026-08-01"))),
  // Newer than everything else, so a date that leaks out of the trading section shows.
  row("ea-one", 19, day("2026-12-28"), { productType: "digital" }),
  row("ea-two", 19, day("2026-12-30"), { productType: "digital" }),
  row("uhf-rfid-wet-inlay-sticker-915mhz-impinj-monza-adhesive-tag-for-inventory-logistics", null, day("2026-12-31"), { isActive: false }),
  row("young-performance-48-training-grade-goose-feather-shuttlecock-selected-for", 5, day("2026-12-31"), { isActive: false }),
];
/** As much of Prisma's `where` as these pages use. SQL's "not equal" is never true for a null, as in MySQL. */
function matches(value, where) {
  return Object.entries(where).every(([key, want]) => {
    if (key === "OR") return want.some((w) => matches(value, w));
    const have = value[key];
    if (want === null || typeof want !== "object") return have === want;
    if ("in" in want) return want.in.includes(have);
    if ("not" in want) return have != null && have !== want.not;
    return have != null && matches(have, want);
  });
}
prisma.product = {
  findMany: async ({ where = {} } = {}) => products.filter((p) => matches(p, where)),
  findFirst: async ({ where }) => products.find((p) => matches(p, where)) ?? null,
  count: async ({ where = {} } = {}) => products.filter((p) => matches(p, where)).length,
};
for (const c of categories) c._count = { products: products.filter((p) => p.isActive && p.categoryId === c.id).length };
prisma.category = {
  findMany: async () => categories.map((c) => ({ ...c, products: products.filter((p) => p.isActive && p.categoryId === c.id) })),
  findUnique: async ({ where }) => categories.find((c) => c.slug === where.slug) ?? null,
};
prisma.productVariant = { findMany: async () => products.flatMap((p) => p.variants.map((v) => ({ id: v.id, productId: p.id, product: { soldBase: p.soldBase } }))) };
prisma.voucher = { findUnique: async ({ where }) => ({ code: where.code, type: "percent", value: money(5), active: true }) };
prisma.$queryRaw = async () => [];

const seo = createSeo(new URL("../client/dist", import.meta.url).pathname.replace(/^\/([A-Z]:)/i, "$1").replace(/%20/g, " "));
function call(handler, url) {
  const u = new URL(url, "https://shop.test");
  return new Promise((resolve, reject) => {
    const res = { status: (code) => ((res.code = code), res), type: () => res, set: () => res, send: resolve, redirect: (code, to) => resolve({ code, to }) };
    handler({ method: "GET", path: u.pathname, originalUrl: url, query: Object.fromEntries(u.searchParams), protocol: "https", get: () => "shop.test" }, res, reject);
  });
}
const unescape = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** The whole page as the server sends it. */
async function page(url) {
  let status;
  const u = new URL(url, "https://shop.test");
  const html = await new Promise((resolve, reject) => {
    const res = { status: (code) => ((status = code), res), type: () => res, set: () => res, send: resolve, redirect: (code, to) => reject(new Error(`${url} redirects (${code}) to ${to}`)) };
    seo.renderPage({ method: "GET", path: u.pathname, originalUrl: url, query: Object.fromEntries(u.searchParams), protocol: "https", get: () => "shop.test" }, res, reject);
  });
  const all = (re) => [...html.matchAll(re)].map((m) => m.slice(1).map(unescape));
  return {
    status,
    html,
    lang: html.match(/<html lang="(.*?)"/)[1],
    title: unescape(html.match(/<title>(.*?)<\/title>/)[1]),
    description: unescape(html.match(/<meta name="description" content="(.*?)"/)[1]),
    canonical: all(/<link rel="canonical" href="(.*?)"/g).flat(),
    alternates: all(/<link rel="alternate" hreflang="(.*?)" href="(.*?)"/g),
    h1: all(/<h1[^>]*>(.*?)<\/h1>/g).flat().map((s) => s.replace(/<[^>]+>/g, "")),
    links: all(/<a\b[^>]*? href="(.*?)"/g).flat(),
    jsonLd: [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1])),
    body: html.slice(html.indexOf('<div id="root">'), html.indexOf("window.__WYR_STATE__")),
  };
}
async function head(url) {
  const html = await call(seo.renderPage, url);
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
for (const c of shopCategories) {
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
  const expected = { "/": "2026-12-25", "/privacy": "2026-12-25", "/products?page=2": "2026-12-25", "/products?category=nfc-tags": "2026-11-20", "/products?category=nfc-tags&page=2": "2026-11-20", "/products?category=smart-home": undefined, "/products/a": "2026-10-12", "/products/d": undefined };
  for (const [url, date] of Object.entries(expected)) {
    assert.ok(url in dates, url);
    assert.equal(dates[url], date, url);
  }
});

await check("phone number: international format in the text, tel: links and JSON-LD; WhatsApp links keep digits only", async () => {
  for (const url of ["/", "/contact", "/ms/"]) {
    const p = await page(url);
    assert.ok(p.body.replace(/<!-- -->/g, "").includes(">+60125978873<"), `${url}: not shown`);
    const tel = p.links.filter((l) => l.startsWith("tel:"));
    assert.ok(tel.length && tel.every((l) => l === "tel:+60125978873"), `${url}: ${tel}`);
    assert.equal(p.jsonLd.find((d) => d["@type"] === "OnlineStore")?.contactPoint.telephone, "+60125978873", url);
    assert.doesNotMatch(p.html, /(?<!6)0125978873/, `${url}: local format`);
    const whatsapp = p.links.filter((l) => l.includes("wa.me"));
    assert.ok(whatsapp.length && whatsapp.every((l) => /^https:\/\/wa\.me\/60125978873(\?|$)/.test(l)), `${url}: ${whatsapp}`);
  }
});

// ---------------------------------------------------------------------------
// Redirects

const redirect = async (url) => {
  const out = await call(seo.renderPage, url);
  assert.equal(typeof out, "object", `${url} is not redirected`);
  return [out.code, out.to];
};
await check("removed products: 301 to their replacement, with or without a trailing slash, keeping campaign tags", async () => {
  const uhf = "/products/uhf-rfid-wet-inlay-sticker-915mhz-impinj-monza-adhesive-tag-for-inventory";
  const shuttlecock = "/products/young-performance-48-training-grade-goose-feather-shuttlecock-selected-for";
  for (const slash of ["", "/"]) {
    assert.deepEqual(await redirect(`${uhf}-logistics${slash}`), [301, uhf]);
    assert.deepEqual(await redirect(`${shuttlecock}${slash}`), [301, "/products"]);
  }
  assert.deepEqual(await redirect(`${uhf}-logistics?variant=9&utm_source=google`), [301, `${uhf}?utm_source=google`]);
});
await check("the trading category list and /ms: 301 to their one address", async () => {
  for (const extra of ["", "&page=2", "&sort=newest&q=gold"]) assert.deepEqual(await redirect(`/products?category=trading-ea-indicators${extra}`), [301, "/trading-tools"]);
  assert.deepEqual(await redirect("/products/?category=trading-ea-indicators&gclid=x"), [301, "/trading-tools?gclid=x"]);
  assert.deepEqual(await redirect("/ms"), [301, "/ms/"]);
  assert.deepEqual(await redirect("/ms?utm_source=fb"), [301, "/ms/?utm_source=fb"]);
});
await check("/ms/products: a product without Malay text goes to its English page; an unknown or removed one is a 404", async () => {
  assert.deepEqual(await redirect("/ms/products/a"), [301, "/products/a"]);
  assert.deepEqual(await redirect("/ms/products/a/?utm_source=fb"), [301, "/products/a?utm_source=fb"]);
  for (const url of ["/ms/products/nope", "/ms/products/constructor", "/ms/products/young-performance-48-training-grade-goose-feather-shuttlecock-selected-for", "/ms/smart-home", "/ms/products", "/ms/about"]) {
    const p = await page(url);
    assert.deepEqual([p.status, p.lang, p.canonical, p.alternates], [404, "ms", [], []], url);
    assert.match(p.html, /name="robots" content="noindex/);
  }
});

// ---------------------------------------------------------------------------
// Trading Tools

const sitemapDates = async () => {
  const xml = await call(seo.sitemap, "/sitemap.xml");
  return Object.fromEntries([...xml.matchAll(/<loc>https:\/\/shop\.test(.*?)<\/loc>(?:<lastmod>(.*?)<\/lastmod>)?/g)].map((m) => [unescape(m[1]), m[2]]));
};
await check("/trading-tools: title, description, canonical, H1 and every trading product in the HTML", async () => {
  const p = await page("/trading-tools");
  assert.deepEqual([p.status, p.lang, p.canonical, p.alternates, p.h1], [200, "en", ["https://shop.test/trading-tools"], [], ["Trading Tools"]]);
  assert.equal(p.title, "Trading Tools — MetaTrader EAs & Indicators | WYR");
  assert.equal(p.description, "Automated MetaTrader 4 & 5 Expert Advisors (EAs) and trading indicators from WYR. Instant digital delivery and setup support.");
  assert.deepEqual([titles.TRADING_TITLE, titles.TRADING_DESCRIPTION], [p.title, p.description]);
  for (const slug of ["ea-one", "ea-two"]) assert.ok(p.links.includes(`/products/${slug}`), slug);
  assert.ok(!p.links.includes("/products/a"));
  assert.deepEqual(p.jsonLd.find((d) => d["@type"] === "BreadcrumbList").itemListElement.map((i) => i.name), ["Home", "Trading Tools"]);
});
await check("product lists leave trading robots out unless they are asked for", async () => {
  const slugs = async (query) => (await listProducts({ pageSize: "100", ...query })).items.map((i) => i.slug);
  const active = products.filter((p) => p.isActive).length;
  for (const sort of ["", "popular", "newest", "price_asc"]) {
    const list = await slugs({ sort });
    assert.ok(!list.some((s) => s.startsWith("ea-")), sort);
    assert.equal(list.length, active - 2);
  }
  assert.ok((await slugs({})).includes("no-category"));
  assert.deepEqual(await slugs({ q: "trading" }), []);
  assert.deepEqual((await slugs({ category: "trading-ea-indicators" })).sort(), ["ea-one", "ea-two"]);
  assert.equal((await slugs({ includeTrading: "1" })).length, active);
});
await check("home and /products link to the section only in the footer and page end, never to its category or robots", async () => {
  for (const url of ["/", "/products", "/products?page=2", "/ms/"]) {
    const p = await page(url);
    assert.ok(!p.links.some((l) => /trading-ea-indicators|\/ea-/.test(l)), url);
    assert.ok(!p.body.includes("Trading EA"), url);
    assert.ok(p.links.includes("/trading-tools"), url);
    assert.ok(!p.body.slice(0, p.body.indexOf("</header>")).includes("trading-tools"), `${url}: in the header`);
  }
});
await check("trading product pages stay up, lead back to the section and have no bulk order card", async () => {
  const p = await page("/products/ea-one");
  assert.deepEqual([p.status, p.canonical], [200, ["https://shop.test/products/ea-one"]]);
  assert.ok(!p.body.includes("bulk-order-card") && !p.links.some((l) => l.includes("trading-ea-indicators")));
  assert.deepEqual(p.jsonLd.find((d) => d["@type"] === "BreadcrumbList").itemListElement[0], { "@type": "ListItem", position: 1, name: "Trading Tools", item: "https://shop.test/trading-tools" });
  const physical = await page("/products/a");
  assert.ok(physical.body.includes("bulk-order-card") && physical.body.includes('data-lead-method="bulk_whatsapp"') && physical.body.includes('data-item-name="Item 1"'));
  assert.ok(physical.links.includes("/contact?topic=bulk&product=Item%201"));
});
await check("sitemap: /trading-tools dated by its newest product, robots listed, no category list, no inactive products", async () => {
  const dates = await sitemapDates();
  assert.equal(dates["/trading-tools"], "2026-12-30");
  assert.equal(dates["/products"], "2026-12-25");
  assert.equal(dates["/products/ea-one"], "2026-12-28");
  assert.ok(!Object.keys(dates).some((u) => u.includes("trading-ea-indicators") || u.includes("logistics") || u.includes("shuttlecock")));
});

// ---------------------------------------------------------------------------
// Bahasa Malaysia

const pairs = [["/", "/ms/"], ...MS_CATEGORY_SLUGS.map((s) => [`/products?category=${s}`, `/ms/${s}`]), ...MS_PRODUCT_SLUGS.map((s) => [`/products/${s}`, `/ms/products/${s}`])];
const SITE = "https://shop.test";
const english = new Map();
const malay = new Map();
await check("15 pairs: lang, self canonical and the same hreflang lines on the English and the Malay page", async () => {
  assert.equal(pairs.length, 15);
  for (const [en, ms] of pairs) {
    english.set(ms, await page(en));
    malay.set(ms, await page(ms));
    for (const [url, lang, p] of [[en, "en", english.get(ms)], [ms, "ms", malay.get(ms)]]) {
      assert.deepEqual([p.status, p.lang, p.canonical], [200, lang, [SITE + url]], url);
      assert.deepEqual(p.alternates, [["en", SITE + en], ["ms", SITE + ms], ["x-default", SITE + en]], url);
      assert.ok(p.html.includes(`property="og:locale" content="${lang}_MY"`), url);
    }
  }
});
await check("English pages without a Malay version have no hreflang", async () => {
  for (const url of ["/products", "/products?category=nfc-tags&page=2", "/products?category=smart-home", "/products/a", "/about", "/contact"]) {
    const p = await page(url);
    assert.deepEqual([p.status, p.lang, p.alternates], [200, "en", []], url);
  }
});
await check("Malay titles and descriptions: as written, unique, within length, price included", async () => {
  const seen = new Set();
  for (const [ms, p] of malay) {
    const slug = ms.split("/").pop();
    const want = ms === "/ms/" ? MS_HOME_META : (MS_CATEGORIES[slug] ?? { title: MS_PRODUCTS[slug].title, description: `Dari RM4.00. ${MS_PRODUCTS[slug].description}` });
    assert.deepEqual([p.title, p.description], [want.title, want.description]);
    assert.ok(p.title.length >= 30 && p.title.length <= 60 && p.description.length >= 100 && p.description.length <= 160, `${ms}: ${p.title.length} / ${p.description.length}`);
    assert.notEqual(p.title, english.get(ms).title);
    seen.add(p.title).add(p.description);
  }
  assert.equal(seen.size, 30);
});
await check("Malay content is in the server's HTML: headings, intros, highlights, specifications and questions", async () => {
  for (const [ms, p] of malay) {
    const slug = ms.split("/").pop();
    const body = unescape(p.body.replace(/&#x27;/g, "'"));
    const text = MS_CATEGORIES[slug] ? [MS_CATEGORIES[slug].name, MS_CATEGORIES[slug].intro] : [];
    if (MS_PRODUCTS[slug]) {
      const m = MS_PRODUCTS[slug];
      text.push(m.tagline, m.intro, ...m.highlights, ...m.specs.flat(), ...m.faqs.flatMap((f) => [f.question, f.answer]), "Pesanan pukal / perniagaan? Hubungi penjual terus");
      assert.match(body, /Tambah ke troli|Pilih satu pilihan untuk ditambah ke troli/, ms);
      assert.deepEqual(p.h1, english.get(ms).h1); // Product names aren't translated.
      assert.ok(!body.includes("English description") && !body.includes("English question"), ms);
      assert.equal(p.jsonLd.find((d) => d["@type"] === "Product").url, SITE + ms);
      assert.deepEqual(p.jsonLd.find((d) => d["@type"] === "FAQPage").mainEntity.map((q) => q.name), m.faqs.map((f) => f.question));
    }
    if (ms === "/ms/") text.push("Bolehkah telefon saya membaca tag NFC?", "Beli mengikut kategori", "Tag & Pelekat NFC");
    for (const part of text) assert.ok(body.includes(part), `${ms}: ${part}`);
  }
});
/** Everything a reader sees or hears: text and the labels of images, buttons and fields. */
const wording = (html) => {
  const clean = html.replace(/<!-- -->/g, "").replace(/<script[\s\S]*$/, "");
  return new Set([...[...clean.matchAll(/>([^<>]+)</g)], ...[...clean.matchAll(/ (?:aria-label|alt|placeholder|title)="([^"]+)"/g)]].map((m) => unescape(m[1].replace(/&#x27;/g, "'")).trim()).filter((s) => /[a-z]{2}/i.test(s)));
};
const SAME_IN_BOTH = [/^Item \d+$/, /^(Alpha|Beta)$/, /^(WYR Technology.*|© .*|NFC · RFID · UHF|WhatsApp|Shopee|Lazada|English|Bahasa Malaysia|EN|BM|WELCOME5|RM\s?[\d.,]+.*|Min\. .*)$/];
await check("nothing on the Malay pages is left in English", async () => {
  const { storeInfo } = await import("../server/src/merchant.js");
  const business = Object.values(storeInfo().business).filter(Boolean);
  for (const [ms, p] of malay) {
    const en = wording(english.get(ms).body);
    const left = [...wording(p.body)].filter((s) => en.has(s) && !SAME_IN_BOTH.some((re) => re.test(s)) && !business.some((b) => b.includes(s) || s.includes(b)));
    assert.deepEqual(left, [], ms);
  }
});
await check("every t(\"…\") text in the client has its Malay wording, with the same {names}", async () => {
  const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client", "src");
  const files = ["components", "pages", "lib"].flatMap((d) => fs.readdirSync(path.join(src, d)).filter((f) => /\.jsx?$/.test(f)).map((f) => path.join(src, d, f)));
  let found = 0;
  for (const file of files.filter((f) => !/i18n\.js$/.test(f))) {
    for (const [, literal] of fs.readFileSync(file, "utf8").matchAll(/\bt\(\s*("(?:[^"\\]|\\.)*")/g)) {
      const key = JSON.parse(literal);
      assert.ok(Object.hasOwn(MS_UI, key), `${path.basename(file)}: ${key}`);
      found++;
    }
  }
  assert.ok(found > 100, String(found));
  const names = (s) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
  for (const [en, ms] of Object.entries(MS_UI)) assert.deepEqual(names(ms), names(en), en);
});
await check("language switcher: the same page in the other language, or /ms/ where there is none", async () => {
  const targets = (p) => Object.fromEntries([...p.body.slice(0, p.body.indexOf("</header>")).matchAll(/<a\b[^>]*>/g)].map(([a]) => [a.match(/hrefLang="(..)"/i)?.[1], a.match(/href="(.*?)"/)?.[1]]).filter(([lang]) => lang).map(([lang, href]) => [lang, unescape(href)]));
  for (const [en, ms] of pairs) for (const p of [english.get(ms), malay.get(ms)]) assert.deepEqual(targets(p), { en, ms });
  for (const url of ["/about", "/products", "/products/a", "/trading-tools"]) assert.deepEqual(targets(await page(url)), { en: url, ms: "/ms/" });
});
await check("Malay pages link to each other where they can", async () => {
  const home = malay.get("/ms/").links;
  for (const slug of MS_CATEGORY_SLUGS) assert.ok(home.includes(`/ms/${slug}`) && !home.includes(`/products?category=${slug}`), slug);
  const tags = malay.get("/ms/uhf-rfid-tags").links;
  for (const slug of MS_PRODUCT_SLUGS.filter((s) => s.startsWith("uhf-"))) assert.ok(tags.includes(`/ms/products/${slug}`), slug);
  assert.ok(tags.includes("/products/c"));
});
await check("sitemap: all 15 Malay pages, each with its date", async () => {
  const dates = await sitemapDates();
  const ms = Object.entries(dates).filter(([u]) => u.startsWith("/ms"));
  assert.deepEqual(ms.map(([u]) => u).sort(), pairs.map(([, m]) => m).sort());
  for (const [en, m] of pairs) assert.ok(dates[m] && dates[m] === dates[en], m);
});

// ---------------------------------------------------------------------------
// llms.txt

await check("llms.txt: every product and Malay page in the sitemap once, contacts, trading tools last on their own", async () => {
  const txt = await call(seo.llms, "/llms.txt");
  const linksIn = (s) => [...s.matchAll(/\]\(https:\/\/shop\.test(.*?)\)/g)].map((m) => m[1]);
  const all = linksIn(txt);
  assert.equal(new Set(all).size, all.length, "a page is listed twice");
  const listed = (urls) => urls.filter((u) => /^\/(ms\/|products\/)/.test(u)).sort();
  assert.deepEqual(listed(all), listed(Object.keys(await sitemapDates())));
  const sections = Object.fromEntries(txt.split(/^## /m).slice(1).map((s) => [s.slice(0, s.indexOf("\n")), s]));
  assert.deepEqual(linksIn(sections["Bahasa Malaysia pages"]).sort(), pairs.map(([, ms]) => ms).sort());
  assert.deepEqual(linksIn(sections["More products"]), ["/products/no-category"]);
  assert.ok(linksIn(sections["NFC Tags & Stickers"]).includes("/products/a"));
  assert.equal(Object.keys(sections).at(-1), "Trading Tools");
  assert.deepEqual(linksIn(sections["Trading Tools"]), ["/trading-tools", "/products/ea-one", "/products/ea-two"]);
  assert.doesNotMatch(txt.slice(0, txt.indexOf("## Trading Tools")), /trading|\/ea-/i);
  for (const part of ["- Phone: +60125978873\n", "- WhatsApp: https://wa.me/60125978873\n", "https://shop.test/contact?topic=bulk\n", "- Shipping: RM", "- Returns: ", "- Payment: ", "- Hours: ", "(https://shop.test/products/a): from RM4.00\n"]) assert.ok(txt.includes(part), part);
  assert.doesNotMatch(txt, /undefined|null|NaN/);
});
console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
