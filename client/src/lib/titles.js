// Page titles, kept within the 30 to 60 characters search results show.
// Mirrored in server/src/seo.js, which writes the same titles into the HTML.
const BRAND = "WYR Technology";
const MAX = 60;
const MIN = 30;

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

export function listTitle(category, page = 1) {
  if (page > 1) return `${category ?? "NFC tags, RFID cards & readers"} · Page ${page} · ${BRAND}`;
  return category ? `${category} in Malaysia · ${BRAND}` : `Shop NFC tags, RFID cards & readers · ${BRAND}`;
}

export function listDescription(category, page = 1) {
  if (category) return `${page > 1 ? `Page ${page}: shop` : "Shop"} ${category} at WYR Technology. Ready stock in Malaysia, ships from Kuala Lumpur.`;
  if (page > 1) return `Page ${page} of our NFC tags, RFID cards, readers and tap-to-review standees. Ready stock in Malaysia, ships from Kuala Lumpur.`;
  return "Browse NFC stickers, NTAG213/215/216 tags, RFID and DESFire cards, readers and tap-to-review standees. Ready stock in Malaysia, ships from Kuala Lumpur.";
}
