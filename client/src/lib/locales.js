// Which pages exist in Bahasa Malaysia, and how their URLs pair with the English ones. Only these pages are
// translated; every other /ms/ URL is a 404 or goes to the English page. No imports, so server/src/seo.js
// reads this file too and both sides always agree.

export const MS_CATEGORY_SLUGS = ["readers-writers", "nfc-tags", "uhf-rfid-tags", "card-printers"];

// Each needs its text in MS_PRODUCTS (ms-content.js).
export const MS_PRODUCT_SLUGS = [
  "rfid-cuid-ic-wet-inlay-sticker-13-56mhz-proximity-contactless-tag-for-access",
  "nfc-ntag-213-215-sticker-labels-13-56mhz-programmable-rfid-tag-for-name-card",
  "uhf-rfid-flexible-electronic-tag-860-960mhz-soft-label-for-assets-inventory",
  "usb-rfid-card-reader-125khz-em4100-id-reader-plug-play-access-control-attendance",
  "nfc-rfid-coin-tag-25mm-13-56mhz-ic-contactless-access-token-card",
  "uhf-rfid-vehicle-windshield-inlay-monza-r6p-windshield-tag-for-fleet-access",
  "uhf-rfid-wet-inlay-9640-u8-chip-860-960mhz-adhesive-tag-for-inventory-assets",
  "nfc-ntag215-square-sticker-labels-13-56mhz-bigger-programmable-rfid-tag-for",
  "nfc-ntag-213-215-tag-sticker-with-nfc-logo-programmable-chip-compatible-with",
  "wyr-technology-usb-mykad-mykid-reader-windows-software-visitor-check-in-vms",
];

export const MS_HOME = "/ms/";

/** "ms" for a path under /ms, else "en". */
export const langOf = (pathname) => (/^\/ms(\/|$)/.test(pathname) ? "ms" : "en");

const trim = (pathname) => pathname.replace(/\/+$/, "") || "/";

/** The Bahasa Malaysia page for an English address such as "/products?category=nfc-tags", or null. */
export function msPathFor(href) {
  const [pathname, search = ""] = href.split("#")[0].split("?");
  const path = trim(pathname);
  if (path === "/") return MS_HOME;
  if (path === "/products") {
    const category = new URLSearchParams(search).get("category");
    return MS_CATEGORY_SLUGS.includes(category) ? `/ms/${category}` : null;
  }
  const slug = path.match(/^\/products\/([^/]+)$/)?.[1];
  return MS_PRODUCT_SLUGS.includes(slug) ? `/ms/products/${slug}` : null;
}

/** The English page for a path under /ms; the home page for one that doesn't exist. */
export function enPathFor(pathname) {
  const path = trim(pathname);
  const category = path.match(/^\/ms\/([^/]+)$/)?.[1];
  if (MS_CATEGORY_SLUGS.includes(category)) return `/products?category=${category}`;
  const slug = path.match(/^\/ms\/products\/([^/]+)$/)?.[1];
  return slug ? `/products/${slug}` : "/";
}
