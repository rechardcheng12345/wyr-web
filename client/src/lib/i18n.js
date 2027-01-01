import { useCallback, useMemo } from "react";
import { useLocation } from "react-router-dom";
import { langOf, msPathFor } from "@/lib/locales";
import { MS_CATEGORIES, MS_CATEGORY_NAMES, MS_UI } from "@/lib/ms-content";

// The English text is the key: t("Add to cart"), t("Only {n} left", { n: 3 }). On /ms/ pages it is looked up
// in MS_UI (ms-content.js); a missing entry shows the English, which _handoff/seo-check.mjs reports.

export function translator(lang) {
  return (text, vars) => {
    const found = (lang === "ms" && MS_UI[text]) || text;
    return vars ? found.replace(/\{(\w+)\}/g, (all, key) => (key in vars ? String(vars[key]) : all)) : found;
  };
}

/** The language comes from the URL alone, so the server and the browser always render the same. */
export const useLang = () => langOf(useLocation().pathname);

export function useT() {
  const lang = useLang();
  return useMemo(() => translator(lang), [lang]);
}

/** On /ms/ pages, turns an English address into its Bahasa Malaysia page where there is one. */
export function useLocalHref() {
  const lang = useLang();
  return useCallback((href) => (lang === "ms" && msPathFor(href)) || href, [lang]);
}

export function categoryName(category, lang) {
  return (lang === "ms" && (MS_CATEGORIES[category?.slug]?.name ?? MS_CATEGORY_NAMES[category?.slug])) || category?.name;
}

/** "5% off" as the server words it (server/src/vouchers.js). */
export function voucherText(description, lang) {
  return lang === "ms" ? description.replace(/^(.+) off$/, "diskaun $1") : description;
}
