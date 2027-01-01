// Page titles, kept within the 30 to 60 characters search results show.
// Mirrored in server/src/seo.js, which writes the same titles into the HTML.
const BRAND = "WYR Technology";
const MAX = 60;
const MIN = 30;

export const HOME_TITLE = "RFID & NFC Reader, Tag and Card Supplier in Malaysia | WYR";
export const HOME_DESCRIPTION = "RFID readers, NFC tags, UHF tags and RFID cards with ready stock in KL. Clear prices per piece, lower for bigger quantities. Delivery across Malaysia.";

// Titles and descriptions for the searches buyers in Malaysia use. They name only what the category sells,
// so update them when that changes. Categories without an entry get the general wording below.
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

export const TRADING_TITLE = "Trading Tools — MetaTrader EAs & Indicators | WYR";
export const TRADING_DESCRIPTION = "Automated MetaTrader 4 & 5 Expert Advisors (EAs) and trading indicators from WYR. Instant digital delivery and setup support.";

export function productTitle(name, category) {
  const full = `${name} · ${BRAND}`;
  if (full.length < MIN && category) return `${name} · ${category} · ${BRAND}`;
  if (full.length <= MAX) return full;
  if (name.length <= MAX) return name;
  return name
    .slice(0, MAX + 1)
    .replace(/\s+\S*$/, "")
    .replace(/(?:\s+(?:and|with|for|&|\+)|[\s,–-])+$/i, "");
}

/** `category`: { name, slug } of the category shown, or undefined for all products. */
export function listTitle(category, page = 1) {
  if (page > 1) return `${category?.name ?? "NFC tags, RFID cards & readers"} · Page ${page} · ${BRAND}`;
  if (CATEGORY_META[category?.slug]) return CATEGORY_META[category.slug].title;
  return category ? `${category.name} in Malaysia · ${BRAND}` : `Shop NFC tags, RFID cards & readers · ${BRAND}`;
}

export function listDescription(category, page = 1) {
  if (page === 1 && CATEGORY_META[category?.slug]) return CATEGORY_META[category.slug].description;
  if (category) return `${page > 1 ? `Page ${page}: shop` : "Shop"} ${category.name} at WYR Technology. Ready stock in Malaysia, ships from Kuala Lumpur.`;
  if (page > 1) return `Page ${page} of our NFC tags, RFID cards, readers and tap-to-review standees. Ready stock in Malaysia, ships from Kuala Lumpur.`;
  return "Browse NFC stickers, NTAG213/215/216 tags, RFID and DESFire cards, readers and tap-to-review standees. Ready stock in Malaysia, ships from Kuala Lumpur.";
}
