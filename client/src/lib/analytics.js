// GA4 events. The gtag snippet is added by server/src/seo.js on public pages in production only, so
// everywhere else (dev, the admin, server rendering) these calls do nothing.
// Never send the buyer's name, email, phone or address here: Google forbids it and the privacy policy rules it out.
import { lineTotal } from "@/lib/pricing";

const CURRENCY = "MYR";

function track(name, params) {
  if (typeof window === "undefined" || typeof window.gtag !== "function") return false;
  try {
    window.gtag("event", name, params);
    return true;
  } catch {
    return false; // Tracking must never break the shop.
  }
}

function toItem({ sku, name, variant, price, qty }) {
  return {
    ...(sku && { item_id: sku }),
    item_name: name ?? sku ?? "Unknown item",
    ...(variant && { item_variant: variant }),
    ...(price != null && { price }),
    quantity: qty,
  };
}

// Added up in sen, so 3 × 0.10 is 0.30.
const sumOf = (lines) => lines.reduce((sen, l) => sen + Math.round(lineTotal(l.price ?? 0, l.qty) * 100), 0) / 100;

/** `lines`: [{ sku, name, variant, price (per piece, RM), qty }] */
function trackItems(event, lines) {
  return track(event, { currency: CURRENCY, value: sumOf(lines), items: lines.map(toItem) });
}

export const trackViewItem = (line) => trackItems("view_item", [line]);
export const trackAddToCart = (line) => trackItems("add_to_cart", [line]);
export const trackBeginCheckout = (lines) => trackItems("begin_checkout", lines);

const PAID_STATUSES = ["paid", "sent_to_bigseller", "shipped", "completed"];
const PURCHASE_KEY = "wyr.gaPurchase.";
// Buyers reopen their order page for weeks to follow the parcel, maybe on another device. Only a fresh
// payment counts, so an old order is never reported as a new sale.
const PURCHASE_WINDOW_MS = 24 * 60 * 60 * 1000;
const sentPurchases = new Set();

function purchaseSent(orderNo) {
  if (sentPurchases.has(orderNo)) return true;
  try {
    return localStorage.getItem(PURCHASE_KEY + orderNo) != null;
  } catch {
    return false;
  }
}

/** Reports an order (as GET /api/orders/:orderNo returns it) once, when the server says it's paid. */
export function trackPurchase(order) {
  if (!PAID_STATUSES.includes(order.status) || !order.paidAt) return;
  if (Date.now() - new Date(order.paidAt).getTime() > PURCHASE_WINDOW_MS) return;
  if (purchaseSent(order.orderNo)) return;
  const sent = track("purchase", {
    transaction_id: order.orderNo,
    currency: CURRENCY,
    value: order.total ?? 0,
    ...(order.shippingFee != null && { shipping: order.shippingFee }),
    items: order.items.map((i) => toItem({ sku: i.sku, name: i.productName, variant: i.variantName, price: i.unitPrice, qty: i.qty })),
  });
  if (!sent) return;
  sentPurchases.add(order.orderNo);
  try {
    localStorage.setItem(PURCHASE_KEY + order.orderNo, "1");
  } catch {
    // Storage blocked: after a reload Google still drops a repeated transaction_id.
  }
}

export const trackWhatsappLead = () => track("generate_lead", { method: "whatsapp" });
/** The contact form sent with the bulk order topic. */
export const trackBulkFormLead = () => track("generate_lead", { method: "bulk_form" });

const isHost = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/** "whatsapp", "shopee", "lazada", "tiktok_shop" or null for any other link. */
function outboundTarget(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (isHost(host, "wa.me") || isHost(host, "whatsapp.com")) return "whatsapp";
  if (isHost(host, "shopee.com.my") || isHost(host, "shope.ee")) return "shopee";
  if (isHost(host, "lazada.com.my")) return "lazada";
  // tiktok.com also has profiles and videos; only the shop counts as a marketplace.
  if (/^shop[\w-]*\.tiktok\.com$/.test(host) || (isHost(host, "tiktok.com") && /^\/(shop|view\/product)(\/|$)/.test(url.pathname))) return "tiktok_shop";
  return null;
}

/**
 * One listener for every WhatsApp and marketplace link on the public pages (see Layout). A link to one
 * product's listing names it in data-item-name; a link to the whole store has none. A WhatsApp link with
 * data-lead-method (e.g. "bulk_whatsapp") reports that method instead of plain "whatsapp".
 */
export function listenForOutboundClicks() {
  const onClick = (e) => {
    if (e.type === "auxclick" && e.button !== 1) return; // Middle click opens a tab; right click doesn't.
    const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
    const target = link && outboundTarget(link.href);
    if (!target) return;
    const { leadMethod, itemName } = link.dataset;
    const item = itemName && { item_name: itemName };
    if (target !== "whatsapp") track("marketplace_click", { platform: target, ...item });
    else if (leadMethod) track("generate_lead", { method: leadMethod, ...item });
    else trackWhatsappLead();
  };
  document.addEventListener("click", onClick, true);
  document.addEventListener("auxclick", onClick, true);
  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("auxclick", onClick, true);
  };
}
