import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { translator } from "@/lib/i18n";
import { siteQuery } from "@/lib/queries";

export const LOGO_SRC = "/images/wyr-logo-mark.png";

export function useSiteInfo() {
  const { data } = useQuery(siteQuery());
  return data ?? { whatsappNumber: null, bulkQuoteMinQty: 50, shopeeUrl: null, shipping: null, minOrderSubtotalRm: null, welcomeVoucher: null };
}

export function shippingText(shipping, lang = "en") {
  if (!shipping) return null;
  const t = translator(lang);
  const rm = (v) => `RM${v.toFixed(2)}`;
  if (shipping.westRm === shipping.eastRm) return t("Shipping: {amount} flat rate anywhere in Malaysia", { amount: rm(shipping.westRm) });
  return t("Shipping: {west} West Malaysia / {east} East Malaysia", { west: rm(shipping.westRm), east: rm(shipping.eastRm) });
}

const DEFAULT_TITLE = "WYR Technology · NFC & RFID hardware";
const DEFAULT_DESCRIPTION = "WYR Technology: NFC tags, RFID cards, readers and tap-to-review standees. Ready stock in Kuala Lumpur.";

function setMetaDescription(content) {
  let tag = document.querySelector('meta[name="description"]');
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute("name", "description");
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}

export function usePageMeta(title, description) {
  useEffect(() => {
    if (!title) return;
    document.title = title;
    if (description) setMetaDescription(description);
    // Reset to the site defaults, not the previous value: the server injects the landing
    // page's own title (server/src/seo.js), which would otherwise stick to other pages.
    return () => {
      document.title = DEFAULT_TITLE;
      setMetaDescription(DEFAULT_DESCRIPTION);
    };
  }, [title, description]);
}

export function whatsappLink(number, text) {
  if (!number) return null;
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
