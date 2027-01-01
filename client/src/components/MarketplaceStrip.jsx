import { ExternalLink } from "lucide-react";
import { useLang, useT, voucherText } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const PLATFORMS = {
  shopee: { label: "Shopee", className: "text-shopee hover:bg-shopee/5" },
  lazada: { label: "Lazada", className: "text-lazada hover:bg-lazada/5" },
};

/** Secondary to the site's own checkout: links out to the same product on each marketplace. */
export function MarketplaceStrip({ links, itemName, welcomeVoucher, className }) {
  const lang = useLang();
  const t = useT();
  const available = links.filter((l) => l.url && PLATFORMS[l.platform]);
  if (available.length === 0) return null;

  return (
    <section aria-label={t("Also on marketplaces")} className={cn("rounded-xl border p-4", className)} data-testid="marketplace-box">
      <p className="text-sm font-medium">{t("Also on {platforms}", { platforms: available.map((l) => PLATFORMS[l.platform].label).join(" / ") })}</p>
      <p className="text-muted-foreground mt-0.5 text-xs">{t("Same products as our Shopee/Lazada shop.")}</p>
      {welcomeVoucher && (
        <p className="mt-2 rounded-md bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800" data-testid="welcome-voucher">
          {t("Buy direct: first order use code")} <span className="font-mono font-semibold">{welcomeVoucher.code}</span> ({voucherText(welcomeVoucher.description, lang)})
        </p>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {available.map((l) => {
          const p = PLATFORMS[l.platform];
          return (
            <a
              key={l.platform}
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              data-item-name={itemName} // read by lib/analytics.js
              className={cn(
                "bg-background inline-flex h-10 items-center justify-center gap-2 rounded-md border px-4 text-sm font-semibold transition-colors",
                "focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px]",
                p.className,
              )}
            >
              {p.label}
              <ExternalLink className="size-4 opacity-80" />
            </a>
          );
        })}
      </div>
    </section>
  );
}
