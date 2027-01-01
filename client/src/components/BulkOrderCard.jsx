import { Mail, MessageCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { useT } from "@/lib/i18n";
import { useSiteInfo, whatsappLink } from "@/lib/site";

/** Invites bulk and business buyers to message the seller. `itemName`: the product asked about, if any. */
export function BulkOrderCard({ itemName }) {
  const site = useSiteInfo();
  const t = useT();
  const text = itemName
    ? t("Hi WYR Technology, I'm enquiring about a bulk / business order for: {item}. Could we discuss quantity and availability?", { item: itemName })
    : t("Hi WYR Technology, I'm enquiring about a bulk / business order. Could we discuss quantity and availability?");
  const whatsapp = whatsappLink(site.whatsappNumber, text);
  return (
    <section className="border-brand-orange/40 bg-brand-orange/5 rounded-xl border p-5" data-testid="bulk-order-card">
      <h2 className="leading-snug font-semibold">{t("Bulk / business order? Talk to the seller directly")}</h2>
      <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">
        {t("Ordering for an office, event, project or reseller? Message us directly for stock availability, formal quotations and custom encoding.")}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {whatsapp && (
          <a
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
            // Both read by lib/analytics.js.
            data-lead-method="bulk_whatsapp"
            data-item-name={itemName}
            className="bg-brand-orange hover:bg-brand-orange-deep focus-visible:ring-ring/50 inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition-colors outline-none focus-visible:ring-[3px]"
          >
            <MessageCircle className="size-4" /> {t("WhatsApp the seller")}
          </a>
        )}
        <Link
          to={`/contact?topic=bulk${itemName ? `&product=${encodeURIComponent(itemName)}` : ""}`}
          className="bg-background hover:bg-accent focus-visible:ring-ring/50 inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors outline-none focus-visible:ring-[3px]"
        >
          <Mail className="size-4" /> {t("Send bulk enquiry")}
        </Link>
      </div>
    </section>
  );
}
