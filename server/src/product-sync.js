import { Prisma } from "@prisma/client";
import { costSale } from "./costing.js";
import { prisma } from "./db.js";
import { notifyAdmin } from "./notify.js";
import { MAX_IMAGES, MAX_VARIANTS, slugify } from "./product-info.js";
import { clearSoldCache } from "./sold.js";

// New products from BigSeller (POST /api/sync/products). New items are keyed into BigSeller first, so the
// pump sends BigSeller's merchant SKU list and the site creates what it doesn't have yet: hidden, without a
// price, with no stock, and flagged needs_setup so it waits in Products › New from BigSeller.
// A SKU the site already has is never changed: the website stays the product information master.

export const MAX_SYNC_PRODUCTS = 5000;
export const LAST_PRODUCT_SYNC_KEY = "_last_product_sync_at";

class InputError extends Error {}

const lower = (s) => s.toLowerCase();

function text(raw, max, label, required = false) {
  if (raw != null && typeof raw !== "string" && typeof raw !== "number") throw new InputError(`${label} must be text`);
  const value = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (required && !value) throw new InputError(`${label} is required`);
  if (value.length > max) throw new InputError(`${label} is longer than ${max} characters`);
  return value || null;
}

/** A measure of 0 or more; BigSeller sends 0 for "not filled in", saved as empty. */
function measure(raw, label, max, unit, decimals) {
  if (raw == null || raw === "") return null;
  const n = typeof raw === "string" ? Number(raw) : raw;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > max) throw new InputError(`${label} must be a number in ${unit}`);
  const factor = 10 ** decimals;
  return Math.round(n * factor) / factor || null;
}

function imageUrl(raw, label) {
  const value = text(raw, 500, label);
  if (!value) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new InputError(`${label} must be a link starting with https://`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new InputError(`${label} must be a link starting with https://`);
  return value;
}

function parseItem(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new InputError("Each product must be an object");
  return {
    sku: text(raw.sku, 80, "sku", true),
    name: text(raw.name, 255, "name", true),
    productName: text(raw.productName, 255, "productName"),
    variation: text(raw.variation, 150, "variation"),
    parentSku: text(raw.parentSku, 80, "parentSku"),
    weightG: measure(raw.weightG, "weightG", 1_000_000, "grams", 0),
    lengthCm: measure(raw.lengthCm, "lengthCm", 9999, "cm", 1),
    widthCm: measure(raw.widthCm, "widthCm", 9999, "cm", 1),
    heightCm: measure(raw.heightCm, "heightCm", 9999, "cm", 1),
    imageUrl: imageUrl(raw.imageUrl, "imageUrl"),
  };
}

async function freeSlug(tx, name, sku) {
  const base = slugify(name) || slugify(sku) || "product";
  const taken = new Set((await tx.product.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } })).map((p) => p.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/**
 * Creates one product with its new variants, or adds the variants to the existing product that has their
 * parent SKU. Every new variant starts with no price and an inventory row of 0. Returns the product id.
 */
function createGroup(items, parent, storeId) {
  return prisma.$transaction(
    async (tx) => {
      let productId = parent?.id;
      if (productId) {
        await tx.product.update({ where: { id: productId }, data: { needsSetup: true } });
      } else {
        const [first] = items;
        const images = [...new Set(items.map((r) => r.imageUrl).filter(Boolean))].slice(0, MAX_IMAGES);
        // Several options of one product share the product's name when the pump knows it; else the first item's.
        const name = first.productName ?? first.name;
        const product = await tx.product.create({
          data: {
            storeId,
            name,
            slug: await freeSlug(tx, name, first.sku),
            parentSku: first.parentSku,
            isActive: false,
            needsSetup: true,
            images: { create: images.map((url, i) => ({ url, sortOrder: i })) },
          },
        });
        productId = product.id;
      }
      // One of several options needs a name to tell it apart; a product of its own doesn't.
      const named = Boolean(parent) || items.length > 1;
      for (const r of items) {
        const variant = await tx.productVariant.create({
          data: {
            productId,
            sku: r.sku,
            variationName: r.variation ?? (named ? r.name.slice(0, 150) : null),
            weightG: r.weightG,
            lengthCm: r.lengthCm,
            widthCm: r.widthCm,
            heightCm: r.heightCm,
            inventory: { create: { available: 0 } },
          },
        });
        r.variantId = variant.id;
      }
      return productId;
    },
    { timeout: 20_000 },
  );
}

/**
 * Marketplace order lines saved before the SKU existed ("unknown SKU") now belong to the new variant: links
 * them and costs their orders, as mapping the SKU by hand does. Cost only, never stock.
 */
async function linkSavedOrderLines(variantId, sku) {
  const where = { variantId: null, noStock: false, sku };
  const lines = await prisma.marketplaceOrderItem.findMany({ where, select: { orderId: true } });
  const orderIds = [...new Set(lines.map((l) => l.orderId))].sort((a, b) => a - b);
  if (!orderIds.length) return 0;
  return prisma.$transaction(
    async (tx) => {
      // Lock the orders first, as the order push does, so a push of one of them waits for this.
      await tx.$queryRaw`SELECT id FROM marketplace_orders WHERE id IN (${Prisma.join(orderIds)}) ORDER BY id FOR UPDATE`;
      const { count } = await tx.marketplaceOrderItem.updateMany({ where: { ...where, orderId: { in: orderIds } }, data: { variantId, packQty: 1 } });
      for (const id of orderIds) await costSale(tx, "marketplace", id, `SKU ${sku} added from BigSeller`);
      return count;
    },
    { timeout: 60_000 },
  );
}

function recordSyncTime() {
  const value = JSON.stringify(new Date().toISOString());
  return prisma.$executeRaw`INSERT INTO settings (\`key\`, value, updated_at) VALUES (${LAST_PRODUCT_SYNC_KEY}, ${value}, NOW()) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = NOW()`.catch(
    (err) => console.error("[sync] could not record the product sync time:", err.message),
  );
}

/** For GET /api/sync/status: when products were last pushed, and how many still wait to be set up. */
export async function productSyncStatus() {
  const [last, waiting] = await Promise.all([
    prisma.setting.findUnique({ where: { key: LAST_PRODUCT_SYNC_KEY } }),
    prisma.product.count({ where: { needsSetup: true } }),
  ]);
  return { lastProductSyncAt: last?.updatedAt ?? null, productsToSetUp: waiting };
}

/**
 * Takes BigSeller's SKU list. Per item: "exists" (the site has this SKU; nothing changes), "mapped" (it is a
 * marketplace SKU on the SKU mapping tab, e.g. a pack; nothing is created), "created" or "error".
 * Items sharing a parentSku become variants of one product; a parentSku an existing product already has
 * adds them to that product as new variants. With apply false nothing is saved.
 */
export async function syncProducts(list, { apply }) {
  const rows = list.map((raw, index) => {
    try {
      return { index, ...parseItem(raw) };
    } catch (err) {
      if (!(err instanceof InputError)) throw err;
      const sku = typeof raw?.sku === "string" || typeof raw?.sku === "number" ? String(raw.sku).trim().slice(0, 80) : null;
      return { index, sku, result: "error", error: err.message };
    }
  });

  const firstAt = new Map();
  for (const r of rows) {
    if (r.result) continue;
    const key = lower(r.sku);
    if (firstAt.has(key)) Object.assign(r, { result: "error", error: `Same SKU as item ${firstAt.get(key)} in this list` });
    else firstAt.set(key, r.index);
  }

  const open = rows.filter((r) => !r.result);
  const skus = open.map((r) => r.sku);
  const [variants, mappings] = skus.length
    ? await Promise.all([
        prisma.productVariant.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true, productId: true } }),
        prisma.platformSku.findMany({ where: { platformSku: { in: skus } }, select: { platformSku: true } }),
      ])
    : [[], []];
  const byVariant = new Map(variants.map((v) => [lower(v.sku), v]));
  const mapped = new Set(mappings.map((m) => lower(m.platformSku)));
  for (const r of open) {
    const v = byVariant.get(lower(r.sku));
    if (v) Object.assign(r, { result: "exists", productId: v.productId, variantId: v.id });
    else if (mapped.has(lower(r.sku))) r.result = "mapped";
  }

  const fresh = open.filter((r) => !r.result);
  const groups = new Map();
  for (const r of fresh) {
    const key = r.parentSku ? `p:${lower(r.parentSku)}` : `s:${lower(r.sku)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const parentSkus = [...new Set(fresh.map((r) => r.parentSku).filter(Boolean))];
  const [parents, store] = await Promise.all([
    parentSkus.length ? prisma.product.findMany({ where: { parentSku: { in: parentSkus } }, select: { id: true, parentSku: true, _count: { select: { variants: true } } } }) : [],
    fresh.length ? prisma.store.findFirst({ orderBy: { id: "asc" }, select: { id: true } }) : null,
  ]);
  const byParent = new Map(parents.map((p) => [lower(p.parentSku), p]));

  let newProducts = 0;
  for (const [key, items] of groups) {
    if (!store) {
      for (const r of items) Object.assign(r, { result: "error", error: "No store set up in the database" });
      continue;
    }
    const parent = key.startsWith("p:") ? byParent.get(key.slice(2)) : undefined;
    const taking = items.slice(0, Math.max(0, MAX_VARIANTS - (parent?._count.variants ?? 0)));
    for (const r of items.slice(taking.length)) Object.assign(r, { result: "error", error: `A product can have at most ${MAX_VARIANTS} variants` });
    if (!taking.length) continue;
    let productId = parent?.id ?? null;
    if (apply) {
      try {
        productId = await createGroup(taking, parent, store.id);
      } catch (err) {
        // Two pushes of the same new SKU at once: one creates it, the other hits the unique key.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
        for (const r of taking) Object.assign(r, { result: "error", error: "This SKU or parent SKU was just created by another request; send it again" });
        continue;
      }
    }
    if (!parent) newProducts++;
    for (const r of taking) Object.assign(r, { result: "created", productId, newProduct: !parent });
  }

  const created = rows.filter((r) => r.result === "created");
  if (apply) {
    for (const r of created) {
      try {
        r.linkedOrderItems = await linkSavedOrderLines(r.variantId, r.sku);
      } catch (err) {
        console.error(`[sync] could not link saved order lines to ${r.sku}:`, err.message);
        r.linkedOrderItems = 0;
        r.warning = "Created, but its saved marketplace order lines could not be linked; they link when those orders are pushed again";
      }
    }
    await recordSyncTime();
    if (created.length) {
      clearSoldCache();
      const lines = created.slice(0, 20).map((r) => `- ${r.sku}: ${r.name}`);
      if (created.length > lines.length) lines.push(`…and ${created.length - lines.length} more`);
      void notifyAdmin({
        title: `${created.length} new SKU${created.length === 1 ? "" : "s"} from BigSeller`,
        body: `${lines.join("\n")}\n\nHidden from the shop until set up: add the website price, category, photos and description under Products › New from BigSeller.`,
        tags: "package",
        priority: "default",
        path: "/system/products",
      });
    }
  }

  const count = (result) => rows.filter((r) => r.result === result).length;
  return {
    dryRun: !apply,
    summary: { created: created.length, newProducts, exists: count("exists"), mapped: count("mapped"), failed: count("error") },
    items: rows.map((r) => ({
      index: r.index,
      sku: r.sku,
      result: r.result,
      ...(r.result === "error" ? { error: r.error } : {}),
      ...(r.result === "exists" || r.result === "created" ? { productId: r.productId } : {}),
      ...(r.result === "created" ? { newProduct: r.newProduct, ...(apply ? { linkedOrderItems: r.linkedOrderItems } : {}), ...(r.warning ? { warning: r.warning } : {}) } : {}),
    })),
  };
}
