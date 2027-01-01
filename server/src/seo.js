// Search-engine support for the production SPA: robots.txt, sitemap.xml, a www -> apex
// redirect, and per-URL <head> tags (title, description, canonical, Open Graph, Product
// JSON-LD) injected into client/dist/index.html, with the page's content server-rendered into it
// (ssr.js), so crawlers that don't run JavaScript still see the right page. Unknown URLs and
// products get a real 404 status, moved ones a 301. /llms.txt is a plain guide to the shop for AI assistants.
import fs from "node:fs";
import path from "node:path";
// The Bahasa Malaysia pages' list, titles and descriptions are read from the client, not mirrored: both files have no imports.
import { enPathFor, langOf, MS_CATEGORY_SLUGS, MS_HOME, MS_PRODUCT_SLUGS, msPathFor } from "../../client/src/lib/locales.js";
import { MS_CATEGORIES, MS_HOME_META, MS_NOT_FOUND_TITLE, MS_PRODUCTS, msProductDescription } from "../../client/src/lib/ms-content.js";
import { NOT_TRADING, TRADING_CATEGORY, TRADING_PATH } from "./constants.js";
import { prisma } from "./db.js";
import { BUSINESS_NAME, businessJsonLd, googleDescription, productBrand, returnPolicyJsonLd, shippingDetailsJsonLd, variantOffer, variantUrl, websiteJsonLd } from "./merchant.js";
import { findProductDetail } from "./routes/products.js";
import { displayNameOf } from "./display-name.js";
import { getSetting } from "./settings.js";
import { siteInfo } from "./site-info.js";
import { renderApp } from "./ssr.js";

/** Google Analytics tag for public pages. GA's enhanced measurement counts SPA route changes itself. */
function analyticsTag(reqPath) {
  const id = getSetting("gaMeasurementId");
  if (!id || reqPath === "/system" || reqPath.startsWith("/system/")) return "";
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
    <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag("js",new Date());gtag("config","${id}");</script>`;
}

const SITE_NAME = BUSINESS_NAME;
const DEFAULT_TITLE = "WYR Technology · NFC & RFID hardware";
const DEFAULT_DESCRIPTION = "WYR Technology: NFC tags, RFID cards, readers and tap-to-review standees. Ready stock in Kuala Lumpur.";
const DEFAULT_IMAGE = "/images/logo.jpeg";

// The home page's title and description and CATEGORY_META mirror client/src/lib/titles.js.
const HOME_TITLE = "RFID & NFC Reader, Tag and Card Supplier in Malaysia | WYR";
const HOME_DESCRIPTION = "RFID readers, NFC tags, UHF tags and RFID cards with ready stock in KL. Clear prices per piece, lower for bigger quantities. Delivery across Malaysia.";

const CATEGORY_META = {
  "readers-writers": {
    title: "RFID Readers & NFC Card Readers in Malaysia | WYR",
    description: "USB RFID readers and NFC card readers in Malaysia: 125 kHz, 13.56 MHz and UHF, including the ACR122U, plus barcode scanners. Ready stock, ships from KL.",
  },
  "nfc-tags": {
    title: "NFC Tags & NTAG213/215 NFC Stickers in Malaysia | WYR",
    description: "NTAG213 and NTAG215 NFC stickers you can program with a phone, plus 13.56 MHz coin tags and inlays. Ready stock in Malaysia, ships from Kuala Lumpur.",
  },
  "uhf-rfid-tags": {
    title: "UHF RFID Tags & Labels Supplier in Malaysia | WYR",
    description: "UHF RFID tags in Malaysia: 860–960 MHz wet inlays, soft labels, windshield tags and anti-metal tags for stock, assets and vehicles. Ships from Kuala Lumpur.",
  },
  "card-printers": {
    title: "HiTi Card Printer & YMCKO Ribbon in Malaysia | WYR",
    description: "HiTi CS-200e ID card printer, YMCKO colour ribbon, black resin ribbon and blank white PVC cards. Ready stock in Malaysia, ships from Kuala Lumpur.",
  },
};

// Public pages worth indexing (path -> title, description).
const STATIC_PAGES = {
  "/": { title: HOME_TITLE, description: HOME_DESCRIPTION },
  "/products": {
    title: "Shop NFC tags, RFID cards & readers · WYR Technology",
    description: "Browse NFC stickers, NTAG213/215/216 tags, RFID and DESFire cards, readers and tap-to-review standees. Ready stock in Malaysia, ships from Kuala Lumpur.",
  },
  [TRADING_PATH]: {
    name: "Trading Tools",
    title: "Trading Tools — MetaTrader EAs & Indicators | WYR",
    description: "Automated MetaTrader 4 & 5 Expert Advisors (EAs) and trading indicators from WYR. Instant digital delivery and setup support.",
  },
  "/about": {
    title: "About us: NFC & RFID supplier in KL · WYR Technology",
    description: "WYR Technology makes NFC and RFID easy to buy in Malaysia: genuine chips, ready stock in Kuala Lumpur and help choosing the right tag.",
  },
  "/contact": {
    title: "Contact us: WhatsApp, phone & email · WYR Technology",
    description: "Questions about NFC tags, RFID cards or bulk orders? Contact WYR Technology by WhatsApp or email.",
  },
  "/shipping": {
    title: "Shipping policy · WYR Technology",
    description: "Shipping fees, dispatch times and delivery times for WYR Technology orders across Peninsular and East Malaysia.",
  },
  "/returns": {
    title: "Returns & refunds · WYR Technology",
    description: "How to return a defective, damaged or wrong item from WYR Technology, and how refunds are paid.",
  },
  "/privacy": {
    title: "Privacy policy · WYR Technology",
    description: "What personal data WYR Technology collects, how it is used and your rights under Malaysia's PDPA.",
  },
  "/terms": {
    title: "Terms & conditions · WYR Technology",
    description: "The terms that apply when you buy from WYR Technology: orders, prices, payment, delivery and returns.",
  },
  "/eink-converter": {
    title: "E-ink card image converter · WYR Technology",
    description: "Convert any photo into a 200 × 300 black, white, red and yellow picture that the e-ink NFC card accepts, ready to write with the NETME app on iPhone.",
  },
};

// Real pages that shouldn't appear in search results (carts, accounts, order status).
const PRIVATE_PAGES = [/^\/cart$/, /^\/checkout(\/return)?$/, /^\/orders\/[^/]+$/, /^\/track$/, /^\/account(\/(login|register|orders))?$/];

// Products taken off the shop that have a replacement. The redirect wins even if the product is switched
// on again, so remove its line here first.
const MOVED = {
  "/products/uhf-rfid-wet-inlay-sticker-915mhz-impinj-monza-adhesive-tag-for-inventory-logistics": "/products/uhf-rfid-wet-inlay-sticker-915mhz-impinj-monza-adhesive-tag-for-inventory",
  "/products/young-performance-48-training-grade-goose-feather-shuttlecock-selected-for": "/products",
};

const ROBOTS_DISALLOW = ["/system", "/api/", "/cart", "/checkout", "/account", "/orders/", "/track"];
// The public pages load their content from these while rendering, and Googlebot obeys robots.txt
// for those requests too: blocked, every product page renders as an error (Search Console "Soft 404").
// The longer Allow rule wins over "Disallow: /api/". The JSON itself carries X-Robots-Tag: noindex (app.js).
const ROBOTS_ALLOW = ["/api/products", "/api/categories", "/api/site"];

// Canonical origin: PUBLIC_BASE_URL in production (it is required for payments anyway).
function siteOrigin(req) {
  const env = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  return env || `${req.protocol}://${req.get("host")}`;
}

/** The path without a trailing slash, as the page tables above spell it. */
const pagePath = (req) => (req.path.length > 1 ? req.path.replace(/\/+$/, "") || "/" : "/");

const firstText = (v) => String((Array.isArray(v) ? v[0] : v) ?? "").trim();

/** `target` with the request's query string, so campaign tags (utm_..., gclid) survive a redirect; `drop` is left out. */
function withQuery(target, req, drop = []) {
  const at = req.originalUrl.indexOf("?");
  const params = new URLSearchParams(at < 0 ? "" : req.originalUrl.slice(at));
  for (const name of drop) params.delete(name);
  const query = params.toString();
  return query ? `${target}?${query}` : target;
}

// What sitemap.xml and llms.txt list. Both start from the products, not the categories, so one without a
// category (as new BigSeller items can be) is in both.
const LISTED_PRODUCTS = { isActive: true, slug: { not: null } };
const LISTED_CATEGORIES = { slug: { not: null }, products: { some: { isActive: true } } };

/** The Bahasa Malaysia pages that are up, given the listed products and categories: the home page, categories, then products. */
function msPagesOf(products, categories) {
  return [
    { path: MS_HOME, ...MS_HOME_META },
    ...MS_CATEGORY_SLUGS.filter((slug) => categories.some((c) => c.slug === slug)).map((slug) => ({ path: `/ms/${slug}`, category: slug, ...MS_CATEGORIES[slug] })),
    ...products.filter((p) => MS_PRODUCT_SLUGS.includes(p.slug)).map((p) => ({ path: `/ms/products/${p.slug}`, product: p, ...MS_PRODUCTS[p.slug] })),
  ];
}

/** Where an old or duplicate address permanently moved to, or null. */
function movedTo(req) {
  const p = pagePath(req);
  if (Object.hasOwn(MOVED, p)) return withQuery(MOVED[p], req, ["variant"]);
  if (p === "/products" && firstText(req.query.category).toLowerCase() === TRADING_CATEGORY) return withQuery(TRADING_PATH, req, ["category", "q", "sort", "page"]);
  if (req.path === "/ms") return withQuery(MS_HOME, req);
  return null;
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const absolute = (origin, url) => (/^https?:\/\//i.test(url) ? url : `${origin}${url.startsWith("/") ? "" : "/"}${url}`);

function truncate(text, max = 160) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 3).replace(/\s+\S*$/, "")}…`;
}

const TITLE_MAX = 60;
const TITLE_MIN = 30;

// Mirrors productTitle(), listTitle() and listDescription() in client/src/lib/titles.js.
function productTitle(name, category) {
  const full = `${name} · ${SITE_NAME}`;
  if (full.length < TITLE_MIN && category) return `${name} · ${category} · ${SITE_NAME}`;
  if (full.length <= TITLE_MAX) return full;
  if (name.length <= TITLE_MAX) return name;
  return name
    .slice(0, TITLE_MAX + 1)
    .replace(/\s+\S*$/, "")
    .replace(/(?:\s+(?:and|with|for|&|\+)|[\s,–-])+$/i, "");
}

function listTitle(category, page) {
  if (page > 1) return `${category?.name ?? "NFC tags, RFID cards & readers"} · Page ${page} · ${SITE_NAME}`;
  if (CATEGORY_META[category?.slug]) return CATEGORY_META[category.slug].title;
  return category ? `${category.name} in Malaysia · ${SITE_NAME}` : STATIC_PAGES["/products"].title;
}

function listDescription(category, page) {
  if (page === 1 && CATEGORY_META[category?.slug]) return CATEGORY_META[category.slug].description;
  if (category) return `${page > 1 ? `Page ${page}: shop` : "Shop"} ${category.name} at WYR Technology. Ready stock in Malaysia, ships from Kuala Lumpur.`;
  if (page > 1) return `Page ${page} of our NFC tags, RFID cards, readers and tap-to-review standees. Ready stock in Malaysia, ships from Kuala Lumpur.`;
  return STATIC_PAGES["/products"].description;
}

const LIST_PAGE_SIZE = 24; // PAGE_SIZE in client/src/lib/queries.js

// Mirrors metaDescription() in client/src/pages/ProductDetailPage.jsx.
function productDescription(product, name) {
  const price = product.minPrice != null ? ` from RM${product.minPrice.toFixed(2)}` : "";
  const text = String(product.description ?? "").replace(/\s+/g, " ").trim();
  if (!text) return `${name}${price}. Ready stock in Malaysia, ships from Kuala Lumpur.`;
  return truncate(`${name}${price}. ${text}`);
}

function productJsonLd(product, raw, origin, url, description = googleDescription(product.description)) {
  const seller = { "@type": "Organization", name: SITE_NAME };
  // One Offer per variant (Google merchant listings don't accept AggregateOffer). The price is
  // per piece, as the page shows it; variants with a minimum quantity say so in eligibleQuantity.
  const offers = product.variants.flatMap((v) => {
    const o = variantOffer(v);
    if (!o) return [];
    return [
      {
        "@type": "Offer",
        url: variantUrl(url, v),
        sku: v.sku,
        ...(v.name && { name: v.name }),
        priceCurrency: "MYR",
        price: o.unitPrice.toFixed(2),
        ...(o.packQty > 1 && { eligibleQuantity: { "@type": "QuantitativeValue", minValue: o.packQty, unitCode: "C62" } }),
        availability: `https://schema.org/${o.inStock ? "InStock" : "OutOfStock"}`,
        itemCondition: "https://schema.org/NewCondition",
        shippingDetails: shippingDetailsJsonLd(Math.round(o.packPrice * 100)),
        hasMerchantReturnPolicy: returnPolicyJsonLd(),
        seller,
      },
    ];
  });
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.displayName ?? product.name,
    description: truncate(description || product.name, 5000),
    image: product.images.map((i) => absolute(origin, i.url)).slice(0, 10),
    sku: product.parentSku ?? product.variants[0]?.sku,
    brand: { "@type": "Brand", name: productBrand(raw) },
    ...(raw.model && { model: raw.model }),
    ...(product.category?.name && { category: product.category.name }),
    url,
    ...(offers.length && { offers }),
  };
}

function productBreadcrumb(product, origin, url) {
  const trading = product.category?.slug === TRADING_CATEGORY;
  const items = [trading ? { name: STATIC_PAGES[TRADING_PATH].name, item: `${origin}${TRADING_PATH}` } : { name: "Products", item: `${origin}/products` }];
  if (product.category?.slug && !trading) items.push({ name: product.category.name, item: `${origin}/products?category=${encodeURIComponent(product.category.slug)}` });
  items.push({ name: product.displayName ?? product.name, item: url });
  return breadcrumbJsonLd(items);
}

function breadcrumbJsonLd(items) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, ...it })),
  };
}

// Decides what the <head> of a given URL should say, and its HTTP status.
async function pageMeta(req, origin) {
  const p = pagePath(req);
  if (langOf(p) === "ms") return msPageMeta(p, origin);

  if (p === "/products" || STATIC_PAGES[p]) {
    const meta = { status: 200, ...STATIC_PAGES[p], canonical: `${origin}${p === "/" ? "/" : p}`, type: "website", jsonLd: [] };
    const home = { name: "Home", item: `${origin}/` };
    if (p === "/") meta.jsonLd.push(businessJsonLd(origin), websiteJsonLd(origin));
    if (p === "/about" || p === "/contact") meta.jsonLd.push(businessJsonLd(origin));
    if (p === "/products") {
      // Category listings and their further pages are their own pages; searches and sorted lists fold into /products.
      const text = (v) => (typeof v === "string" ? v.trim() : "");
      const slug = text(req.query.category);
      const cat = slug ? await prisma.category.findUnique({ where: { slug }, select: { id: true, name: true, slug: true } }) : null;
      const category = cat?.name ? cat : null;
      const plainList = !text(req.query.q) && !text(req.query.sort) && Boolean(category) === Boolean(slug);
      let page = plainList ? Math.max(1, Number.parseInt(text(req.query.page), 10) || 1) : 1;
      if (page > 1) {
        const total = await prisma.product.count({ where: { isActive: true, ...(category ? { categoryId: category.id } : NOT_TRADING) } });
        if (page > Math.ceil(total / LIST_PAGE_SIZE)) page = 1;
      }
      const params = new URLSearchParams({ ...(category && { category: category.slug }), ...(page > 1 && { page: String(page) }) }).toString();
      meta.title = listTitle(category, page);
      meta.description = listDescription(category, page);
      meta.canonical = `${origin}/products${params && `?${params}`}`;
      meta.jsonLd.push(breadcrumbJsonLd([home, { name: "Products", item: `${origin}/products` }, ...(category ? [{ name: category.name, item: `${origin}/products?category=${encodeURIComponent(category.slug)}` }] : [])]));
    } else if (p !== "/") {
      meta.jsonLd.push(breadcrumbJsonLd([home, { name: STATIC_PAGES[p].name ?? STATIC_PAGES[p].title.replace(/(?::.*)? · WYR Technology$/, ""), item: meta.canonical }]));
    }
    return meta;
  }

  const productMatch = p.match(/^\/products\/([^/]+)$/);
  if (productMatch) {
    const slug = decodeURIComponent(productMatch[1]);
    const found = await findProductDetail(slug);
    if (!found) return notFound();
    const { raw, product } = found;
    const name = product.displayName ?? product.name;
    const url = `${origin}/products/${encodeURIComponent(raw.slug)}`;
    return {
      status: 200,
      product,
      title: productTitle(name, product.category?.name),
      description: productDescription(product, name),
      canonical: url,
      type: "product",
      image: product.images[0]?.url,
      // Products kept off Google get no Product markup either, so Google can't list them from the page.
      jsonLd: [...(raw.showOnGoogle ? [productJsonLd(product, raw, origin, url)] : []), productBreadcrumb(product, origin, url)],
    };
  }

  if (p === "/system" || p.startsWith("/system/")) return { status: 200, title: DEFAULT_TITLE, noindex: true, jsonLd: [] };
  if (PRIVATE_PAGES.some((re) => re.test(p))) return { status: 200, title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION, noindex: true, jsonLd: [] };
  return notFound();
}

/** pageMeta() for the Bahasa Malaysia pages. `redirect`: the English page of a product that isn't translated. */
async function msPageMeta(p, origin) {
  const home = { name: "Laman Utama", item: `${origin}${MS_HOME}` };
  if (p === "/ms") return { status: 200, ...MS_HOME_META, canonical: home.item, type: "website", jsonLd: [businessJsonLd(origin)] };

  const category = MS_CATEGORY_SLUGS.find((slug) => p === `/ms/${slug}`);
  if (category && (await prisma.category.findUnique({ where: { slug: category }, select: { id: true } }))) {
    const { name, title, description } = MS_CATEGORIES[category];
    const canonical = `${origin}/ms/${category}`;
    return { status: 200, title, description, canonical, type: "website", jsonLd: [breadcrumbJsonLd([home, { name, item: canonical }])] };
  }

  const slug = p.match(/^\/ms\/products\/([^/]+)$/)?.[1];
  const found = slug && (await findProductDetail(decodeURIComponent(slug)));
  if (!found) return { ...notFound(), title: MS_NOT_FOUND_TITLE };
  const { raw, product } = found;
  if (!MS_PRODUCT_SLUGS.includes(raw.slug)) return { redirect: `/products/${encodeURIComponent(raw.slug)}` };
  const canonical = `${origin}/ms/products/${raw.slug}`;
  const crumbs = [home];
  const categoryText = MS_CATEGORIES[product.category?.slug];
  if (categoryText) crumbs.push({ name: categoryText.name, item: `${origin}/ms/${product.category.slug}` });
  crumbs.push({ name: product.displayName ?? product.name, item: canonical });
  return {
    status: 200,
    product,
    title: MS_PRODUCTS[raw.slug].title,
    description: msProductDescription(raw.slug, product.minPrice),
    canonical,
    type: "product",
    image: product.images[0]?.url,
    jsonLd: [...(raw.showOnGoogle ? [productJsonLd(product, raw, origin, canonical, MS_PRODUCTS[raw.slug].intro)] : []), breadcrumbJsonLd(crumbs)],
  };
}

/** The English and Bahasa Malaysia addresses of a page that has both (from its canonical address), or null. */
function alternatesOf(canonical, origin) {
  const path = canonical.slice(origin.length);
  const ms = langOf(path) === "ms" ? path : msPathFor(path);
  if (!ms) return null;
  const en = enPathFor(ms);
  // Page 2 of a category and the like have no counterpart of their own.
  return path === ms || path === en ? { en: `${origin}${en}`, ms: `${origin}${ms}` } : null;
}

function notFound() {
  return { status: 404, title: `Page not found · ${SITE_NAME}`, description: DEFAULT_DESCRIPTION, noindex: true, jsonLd: [] };
}

function headTags(meta, origin) {
  const tags = [];
  if (meta.noindex) tags.push('<meta name="robots" content="noindex, nofollow" />');
  if (meta.canonical) {
    const image = absolute(origin, meta.image || DEFAULT_IMAGE);
    const alternates = alternatesOf(meta.canonical, origin);
    const locales = langOf(meta.canonical.slice(origin.length)) === "ms" ? ["ms_MY", "en_MY"] : ["en_MY", "ms_MY"];
    tags.push(
      `<link rel="canonical" href="${escapeHtml(meta.canonical)}" />`,
      // The same three lines on both pages: search engines ignore hreflang that isn't returned.
      ...(alternates ? [["en", alternates.en], ["ms", alternates.ms], ["x-default", alternates.en]].map(([lang, url]) => `<link rel="alternate" hreflang="${lang}" href="${escapeHtml(url)}" />`) : []),
      `<meta property="og:site_name" content="${SITE_NAME}" />`,
      `<meta property="og:type" content="${meta.type === "product" ? "product" : "website"}" />`,
      `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
      `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
      `<meta property="og:url" content="${escapeHtml(meta.canonical)}" />`,
      `<meta property="og:image" content="${escapeHtml(image)}" />`,
      `<meta property="og:locale" content="${locales[0]}" />`,
      ...(alternates ? [`<meta property="og:locale:alternate" content="${locales[1]}" />`] : []),
      '<meta name="twitter:card" content="summary_large_image" />',
    );
  }
  for (const data of meta.jsonLd) {
    // Escape "<" so product text can never close the script tag.
    tags.push(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`);
  }
  return tags.join("\n    ");
}

// 301 www.<host> to <host> when PUBLIC_BASE_URL names the bare domain, so there is one copy of each page.
export function redirectWww(req, res, next) {
  const env = process.env.PUBLIC_BASE_URL?.trim();
  const host = req.get("host") ?? "";
  if (env && (req.method === "GET" || req.method === "HEAD") && host.toLowerCase().startsWith("www.")) {
    try {
      const canonical = new URL(env);
      if (canonical.host.toLowerCase() === host.slice(4).toLowerCase()) {
        res.redirect(301, `${canonical.origin}${req.originalUrl}`);
        return;
      }
    } catch {
      // Bad PUBLIC_BASE_URL: serve the page rather than break the site.
    }
  }
  next();
}

export function createSeo(clientDist) {
  const indexPath = path.join(clientDist, "index.html");
  let template = null;
  const loadTemplate = () => (template ??= fs.readFileSync(indexPath, "utf8"));

  function robots(req, res) {
    const origin = siteOrigin(req);
    const lines = ["User-agent: *", "Allow: /", ...ROBOTS_ALLOW.map((a) => `Allow: ${a}`), ...ROBOTS_DISALLOW.map((d) => `Disallow: ${d}`), "", `Sitemap: ${origin}/sitemap.xml`, `# Guide for AI assistants: ${origin}/llms.txt`, ""];
    res.type("text/plain").set("Cache-Control", "public, max-age=3600").send(lines.join("\n"));
  }

  async function sitemap(req, res, next) {
    try {
      const origin = siteOrigin(req);
      const [products, categories, total] = await Promise.all([
        prisma.product.findMany({ where: LISTED_PRODUCTS, select: { slug: true, categoryId: true, createdAt: true }, orderBy: { id: "asc" } }),
        prisma.category.findMany({ where: LISTED_CATEGORIES, select: { id: true, slug: true, _count: { select: { products: { where: { isActive: true } } } } }, orderBy: { id: "asc" } }),
        prisma.product.count({ where: { isActive: true, ...NOT_TRADING } }),
      ]);
      // Lists longer than one page: ?page=2 and up, the pages the Next links lead to.
      const morePages = (url, count) => Array.from({ length: Math.max(0, Math.ceil(count / LIST_PAGE_SIZE) - 1) }, (_, i) => `${url}${url.includes("?") ? "&" : "?"}page=${i + 2}`);
      // <lastmod> as a W3C date. The products table has no updated_at, so this is the day a product was added;
      // later edits don't show. Lists and static pages carry the day of their newest product.
      const newest = (list) => list.reduce((latest, p) => (p.createdAt > latest ? p.createdAt : latest), null);
      const entry = (loc, date) => ({ loc, lastmod: date?.toISOString().slice(0, 10) });
      const inCategory = (slug) => {
        const id = categories.find((c) => c.slug === slug)?.id;
        return id == null ? [] : products.filter((p) => p.categoryId === id);
      };
      const trading = new Set(inCategory(TRADING_CATEGORY));
      const latest = newest(products.filter((p) => !trading.has(p)));
      const msPages = msPagesOf(products, categories).map((m) => entry(`${origin}${m.path}`, m.product ? m.product.createdAt : m.category ? newest(inCategory(m.category)) : latest));
      const urls = [
        ...Object.keys(STATIC_PAGES).map((p) => entry(`${origin}${p}`, p === TRADING_PATH ? newest([...trading]) : latest)),
        ...morePages(`${origin}/products`, total).map((u) => entry(u, latest)),
        // The trading category is the /trading-tools page above; its list address redirects there.
        ...categories.filter((c) => c.slug !== TRADING_CATEGORY).flatMap((c) => {
          const url = `${origin}/products?category=${encodeURIComponent(c.slug)}`;
          const date = newest(inCategory(c.slug));
          return [url, ...morePages(url, c._count.products)].map((u) => entry(u, date));
        }),
        ...products.map((p) => entry(`${origin}/products/${encodeURIComponent(p.slug)}`, p.createdAt)),
        ...msPages,
      ];
      const body = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...urls.map(({ loc, lastmod }) => `  <url><loc>${escapeHtml(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`),
        "</urlset>",
        "",
      ].join("\n");
      res.type("application/xml").set("Cache-Control", "public, max-age=3600").send(body);
    } catch (err) {
      next(err);
    }
  }

  // llmstxt.org: who the shop is, its terms and contacts, and a link to every category and product in sitemap.xml.
  async function llms(req, res, next) {
    try {
      const origin = siteOrigin(req);
      const [site, products, categories] = await Promise.all([
        siteInfo(),
        prisma.product.findMany({
          where: LISTED_PRODUCTS,
          select: { name: true, displayName: true, slug: true, categoryId: true, variants: { select: { price: true, specialPrice: true } } },
          orderBy: { id: "asc" },
        }),
        prisma.category.findMany({ where: LISTED_CATEGORIES, select: { id: true, name: true, slug: true }, orderBy: { id: "asc" } }),
      ]);
      const rm = (v) => `RM${v.toFixed(2)}`;
      const line = (t) => String(t ?? "").replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
      const { shipping, policies, business } = site;
      const fee = shipping.westRm === shipping.eastRm ? `${rm(shipping.westRm)} per order anywhere in Malaysia` : `${rm(shipping.westRm)} per order to Peninsular Malaysia, ${rm(shipping.eastRm)} to Sabah, Sarawak and Labuan`;
      const link = (title, path, note) => `- [${line(title.replace(/ (?:· WYR Technology|\| WYR)$/, ""))}](${origin}${path})${note ? `: ${note}` : ""}`;
      const page = (path) => link(STATIC_PAGES[path].title, path, STATIC_PAGES[path].description);
      const productLine = (p) => {
        const prices = p.variants.map((v) => v.specialPrice ?? v.price).filter((v) => v != null).map((v) => v.toNumber());
        return link(displayNameOf(p), `/products/${encodeURIComponent(p.slug)}`, prices.length ? `from ${rm(Math.min(...prices))}` : "");
      };
      const trading = categories.find((c) => c.slug === TRADING_CATEGORY);
      const shopCategories = categories.filter((c) => c !== trading && c.name);
      const productsIn = (c) => products.filter((p) => p.categoryId === c.id);
      // Whatever the other sections don't cover, so every product is listed once.
      const covered = new Set([...shopCategories, ...(trading ? [trading] : [])].map((c) => c.id));
      const uncategorised = products.filter((p) => !covered.has(p.categoryId));
      const section = (title, lines) => ["", `## ${line(title)}`, "", ...lines];
      const body = [
        `# ${SITE_NAME}`,
        "",
        "> Online shop in Kuala Lumpur, Malaysia, selling NFC tags, RFID cards, UHF RFID labels, readers and tap-to-review standees. Prices are in Malaysian ringgit (RM). Ships within Malaysia only.",
        "",
        `- Shipping: ${fee}${shipping.freeThresholdRm != null ? `, free for orders of ${rm(shipping.freeThresholdRm)} or more` : ""}.`,
        `- Returns: ${policies.returnDays} days for faulty, damaged or wrong items.`,
        "- Payment: FPX online banking through ToyyibPay.",
        `- Bulk and business orders (${site.bulkQuoteMinQty} pieces or more, custom printing and encoding): use the bulk / business order box on any physical product page, which has a WhatsApp button and a link to the quote form, or go straight to the form at ${origin}/contact?topic=bulk`,
        ...(business.phone ? [`- Phone: ${line(business.phone)}`] : []),
        ...(site.whatsappNumber ? [`- WhatsApp: https://wa.me/${site.whatsappNumber}`] : []),
        ...(business.hours ? [`- Hours: ${line(business.hours)}`] : []),
        ...section("Main pages", ["/products", "/about", "/contact", "/shipping", "/returns", "/eink-converter"].map(page)),
        ...section("Bahasa Malaysia pages", msPagesOf(products, categories).map((m) => link(m.title, m.path, m.description))),
        ...shopCategories.flatMap((c) => section(c.name, [link(`All ${c.name}`, `/products?category=${encodeURIComponent(c.slug)}`), ...productsIn(c).map(productLine)])),
        ...(uncategorised.length ? section("More products", uncategorised.map(productLine)) : []),
        ...section("Optional", ["/privacy", "/terms"].map(page)),
        // Last and on its own: downloads for MetaTrader, not part of the NFC and RFID range above.
        ...(trading ? section(STATIC_PAGES[TRADING_PATH].name, ["Digital products for MetaTrader, separate from the NFC and RFID products above.", "", page(TRADING_PATH), ...productsIn(trading).map(productLine)]) : []),
        "",
      ].join("\n");
      res.type("text/plain").set("Cache-Control", "public, max-age=3600").send(body);
    } catch (err) {
      next(err);
    }
  }

  // SPA fallback: index.html with this URL's head tags, its rendered content and the right status code.
  async function renderPage(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    try {
      const moved = movedTo(req);
      if (moved) return res.redirect(301, moved);
      const origin = siteOrigin(req);
      let meta;
      try {
        meta = await pageMeta(req, origin);
      } catch (err) {
        // A database hiccup shouldn't take the shop down: fall back to the generic head.
        console.error("[seo] page meta failed:", err);
        meta = { status: 200, title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION, jsonLd: [] };
      }
      if (meta.redirect) return res.redirect(301, withQuery(meta.redirect, req));
      // Only indexable pages are rendered; carts, accounts, the admin and 404s stay browser-only.
      const page = meta.canonical ? await renderApp(req.originalUrl, { product: meta.product }) : null;
      if (page) meta.jsonLd = [...meta.jsonLd, ...page.jsonLd];
      // Replacements are functions because "$" in page text would be read as a pattern.
      let html = loadTemplate()
        .replace(/<html lang="[^"]*"/, `<html lang="${langOf(req.path)}"`)
        .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(meta.title ?? DEFAULT_TITLE)}</title>`)
        .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${escapeHtml(meta.description ?? DEFAULT_DESCRIPTION)}" />`);
      const tags = [headTags(meta, origin), page?.head, analyticsTag(req.path)].filter(Boolean).join("\n    ");
      if (tags) html = html.replace(/\s*<\/head>/, () => `\n    ${tags}\n  </head>`);
      if (page) {
        const state = JSON.stringify(page.state).replace(/</g, "\\u003c");
        html = html.replace('<div id="root"></div>', () => `<div id="root">${page.html}</div>\n    <script>window.__WYR_STATE__=${state}</script>`);
      }
      res.status(meta.status).type("html").set("Cache-Control", "no-cache");
      if (meta.noindex) res.set("X-Robots-Tag", "noindex, nofollow");
      res.send(html);
    } catch (err) {
      next(err);
    }
  }

  return { robots, sitemap, llms, renderPage };
}
