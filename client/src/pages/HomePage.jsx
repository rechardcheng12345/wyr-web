import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CalendarHeart,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  MapPin,
  MessageCircle,
  Nfc,
  Package,
  Printer,
  Radio,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Star,
  Store,
  Truck,
  UtensilsCrossed,
  Warehouse,
  Wifi,
} from "lucide-react";
import { Link } from "react-router-dom";
import { ErrorState } from "@/components/ErrorState";
import { FaqList } from "@/components/FaqList";
import { ProductCard, ProductCardSkeleton, ProductGrid, ProductImage } from "@/components/ProductCard";
import { Skeleton } from "@/components/ui/skeleton";
import { homeFaqs } from "@/lib/faq";
import { hourText } from "@/lib/policy-text";
import { BEST_SELLER_COUNT, bestSellersQuery, categoriesQuery } from "@/lib/queries";
import { usePageMeta, useSiteInfo, whatsappLink } from "@/lib/site";
import { HOME_DESCRIPTION, HOME_TITLE } from "@/lib/titles";
import { formatPrice, formatSold } from "@/lib/utils";

const CATEGORY_ICONS = {
  "nfc-tags": Nfc,
  "rfid-cards": CreditCard,
  "uhf-rfid-tags": Radio,
  "readers-writers": ScanLine,
  "review-social-nfc": Star,
  "gps-trackers": MapPin,
  "card-printers": Printer,
  "smart-home": Wifi,
  others: Package,
};

const USE_CASES = [
  {
    icon: UtensilsCrossed,
    title: "Restaurants & retail",
    body: "Tap-to-review standees that send customers straight to your Google review page.",
    to: "/products?category=review-social-nfc",
  },
  {
    icon: Building2,
    title: "Offices & condos",
    body: "RFID access cards and key fobs for doors, lifts, lockers and attendance.",
    to: "/products?category=rfid-cards",
  },
  {
    icon: CalendarHeart,
    title: "Events & marketing",
    body: "NFC stickers and cards that open a link, menu, Wi-Fi login or social profile.",
    to: "/products?category=nfc-tags",
  },
  {
    icon: Warehouse,
    title: "Warehouses & assets",
    body: "UHF RFID labels and readers for stock counts and asset tracking.",
    to: "/products?category=uhf-rfid-tags",
  },
];

const PERKS = [
  { icon: Store, title: "Ready stock in KL", body: "Popular chips and readers are on the shelf, not ordered in after you pay." },
  { icon: BadgeCheck, title: "Tested chips", body: "Genuine NXP NTAG, MIFARE and Impinj inlays." },
  { icon: Smartphone, title: "Help programming", body: "Not sure which chip? We'll point you to the right one." },
  { icon: FileText, title: "Invoice for your company", body: "Buying for a business? Ask us and we'll issue an official invoice for your order." },
];

// The hero shows the top sellers; the grid below continues from there.
const HERO_COUNT = 4;

function useBestSellers() {
  return useQuery(bestSellersQuery());
}

/** Top sellers with photo, price and sold count, so the first screen already shows real products. */
function HeroBestSellers() {
  const { data, isPending, isError } = useBestSellers();
  if (isError) return null;
  return (
    <div className="relative">
      <div className="bg-brand-orange/25 absolute -top-12 -right-10 size-56 rounded-full blur-3xl" aria-hidden />
      <div className="bg-brand-blue/40 absolute -bottom-12 -left-10 size-56 rounded-full blur-3xl" aria-hidden />
      <div className="relative">
        <p className="text-xs font-semibold tracking-[0.14em] text-slate-300 uppercase">Best sellers</p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4">
          {isPending
            ? Array.from({ length: HERO_COUNT }, (_, i) => <Skeleton key={i} className="aspect-[3/4] rounded-2xl bg-white/10" />)
            : data.items.slice(0, HERO_COUNT).map((p, i) => {
                const name = p.displayName ?? p.name;
                return (
                  <Link
                    key={p.id}
                    to={`/products/${p.slug}`}
                    className="group focus-visible:ring-brand-orange text-foreground flex flex-col overflow-hidden rounded-2xl bg-white shadow-lg transition-transform outline-none hover:-translate-y-0.5 focus-visible:ring-2"
                  >
                    <ProductImage src={p.image} alt={name} loading={i < 2 ? "eager" : "lazy"} className="aspect-square w-full" />
                    <span className="flex flex-1 flex-col gap-1 p-3">
                      <span className="line-clamp-2 text-sm leading-snug font-medium">{name}</span>
                      <span className="mt-auto flex flex-wrap items-baseline justify-between gap-x-2 pt-1">
                        <span className="font-semibold">
                          {p.maxPrice != null && p.minPrice != null && p.maxPrice > p.minPrice && (
                            <span className="text-muted-foreground text-xs font-normal">from </span>
                          )}
                          {formatPrice(p.minPrice)}
                        </span>
                        {p.sold > 0 && <span className="text-muted-foreground text-xs">{formatSold(p.sold)}</span>}
                      </span>
                    </span>
                  </Link>
                );
              })}
        </div>
      </div>
    </div>
  );
}

function Hero({ whatsapp }) {
  return (
    <section className="bg-brand-navy relative overflow-hidden text-white">
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{ backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)", backgroundSize: "24px 24px" }}
      />
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-12 md:py-16 lg:grid-cols-2">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium ring-1 ring-white/15">
            <span className="bg-brand-orange size-1.5 rounded-full" />
            NFC · RFID · UHF supplier in Malaysia
          </p>
          <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-balance sm:text-5xl lg:text-[3.2rem] lg:leading-[1.08]">
            NFC tags, RFID cards & readers, <span className="text-brand-orange">in stock in Kuala Lumpur</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg text-slate-300">
            NTAG stickers, access cards, key fobs, UHF labels and USB readers. Clear prices per piece, and lower prices for bigger quantities.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/products"
              className="bg-brand-orange hover:bg-brand-orange-deep inline-flex h-12 items-center gap-2 rounded-lg px-6 font-semibold text-white shadow-lg transition-colors"
            >
              Shop all products <ArrowRight className="size-4" />
            </Link>
            {whatsapp && (
              <a
                href={whatsapp}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-12 items-center gap-2 rounded-lg px-6 font-semibold text-white ring-1 ring-white/30 transition-colors hover:bg-white/10"
              >
                <MessageCircle className="size-4" /> Get a bulk quote
              </a>
            )}
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-300">
            {["Ready stock in KL", "Genuine NXP chips", "Ships to all of Malaysia"].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <CheckCircle2 className="text-brand-orange size-4" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <HeroBestSellers />
      </div>
    </section>
  );
}

const ringgit = (v) => `RM${Number.isInteger(v) ? v : v.toFixed(2)}`;

/** What a first-time buyer checks before paying: delivery cost and speed, payment, returns, who the seller is. */
function TrustStrip({ site }) {
  const { shipping, policies, business } = site;
  const everywhere = "Anywhere in Malaysia, Sabah and Sarawak included";
  const items = [
    shipping?.freeThresholdRm != null
      ? { icon: Truck, title: `Free shipping from ${ringgit(shipping.freeThresholdRm)}`, body: everywhere, to: "/shipping" }
      : { icon: Truck, title: "Ships nationwide", body: everywhere, to: "/shipping" },
    policies && {
      icon: Clock,
      title: "Same-day dispatch",
      body: `For orders paid before ${hourText(policies.dispatchCutoffHour)} on a working day`,
      to: "/shipping",
    },
    { icon: ShieldCheck, title: "Secure FPX payment", body: "Pay by online banking through ToyyibPay" },
    policies && { icon: RotateCcw, title: `${policies.returnDays}-day returns`, body: "If an item is faulty or not what you ordered", to: "/returns" },
    business?.regNo && { icon: BadgeCheck, title: "Registered company", body: `SSM no. ${business.regNo}`, to: "/about" },
  ].filter(Boolean);
  return (
    <section className="bg-card border-b" aria-label="Why you can order with confidence">
      <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-5 px-4 py-6 sm:grid-cols-3 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
        {items.map(({ icon: Icon, title, body, to }) => {
          const content = (
            <>
              <span className="bg-brand-orange/10 text-brand-orange-deep grid size-10 shrink-0 place-items-center rounded-lg">
                <Icon className="size-5" />
              </span>
              <span>
                <span className="block text-sm leading-tight font-semibold">{title}</span>
                <span className="text-muted-foreground mt-1 block text-xs leading-snug">{body}</span>
              </span>
            </>
          );
          return (
            <li key={title}>
              {to ? (
                <Link to={to} className="focus-visible:ring-ring/50 flex items-start gap-3 rounded-lg outline-none hover:underline focus-visible:ring-[3px]">
                  {content}
                </Link>
              ) : (
                <div className="flex items-start gap-3">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ShopByNeed() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {USE_CASES.map(({ icon: Icon, title, body, to }) => (
        <Link
          key={title}
          to={to}
          className="group bg-card hover:border-brand-orange/50 focus-visible:ring-ring/50 flex flex-col rounded-xl border p-5 transition-all outline-none hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-[3px]"
        >
          <span className="bg-brand-orange/10 text-brand-orange-deep group-hover:bg-brand-orange grid size-10 place-items-center rounded-lg transition-colors group-hover:text-white">
            <Icon className="size-5" />
          </span>
          <span className="mt-4 leading-snug font-semibold">{title}</span>
          <span className="text-muted-foreground mt-1.5 flex-1 text-sm leading-relaxed">{body}</span>
          <span className="text-brand-orange-deep mt-3 inline-flex items-center gap-1 text-sm font-semibold">
            Browse <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </span>
        </Link>
      ))}
    </div>
  );
}

function SectionHeading({ eyebrow, title, action }) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div>
        <p className="text-brand-orange-deep text-xs font-semibold tracking-[0.14em] uppercase">{eyebrow}</p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
      </div>
      {action}
    </div>
  );
}

function Categories() {
  const { data, isPending, isError, refetch } = useQuery(categoriesQuery());
  if (isError) return <ErrorState onRetry={() => refetch()} />;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {isPending
        ? Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)
        : data
            .filter((c) => c.productCount > 0 && c.slug)
            .map((c) => {
              const Icon = CATEGORY_ICONS[c.slug] ?? Package;
              return (
                <Link
                  key={c.id}
                  to={`/products?category=${c.slug}`}
                  className="group bg-card hover:border-brand-orange/50 focus-visible:ring-ring/50 flex flex-col justify-between gap-4 rounded-xl border p-4 transition-all outline-none hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-[3px]"
                >
                  <span className="bg-primary/10 text-primary group-hover:bg-brand-orange grid size-11 place-items-center rounded-lg transition-colors group-hover:text-white">
                    <Icon className="size-5" />
                  </span>
                  <span>
                    <span className="block text-sm leading-tight font-semibold">{c.name}</span>
                    <span className="text-muted-foreground mt-1 flex items-center gap-1 text-xs">
                      {c.productCount} products
                      <ArrowRight className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />
                    </span>
                  </span>
                </Link>
              );
            })}
    </div>
  );
}

function MoreBestSellers() {
  const { data, isPending, isError, refetch } = useBestSellers();
  if (isError) return <ErrorState onRetry={() => refetch()} />;
  return (
    <ProductGrid>
      {isPending
        ? Array.from({ length: BEST_SELLER_COUNT - HERO_COUNT }, (_, i) => <ProductCardSkeleton key={i} />)
        : data.items.slice(HERO_COUNT).map((p) => <ProductCard key={p.id} product={p} />)}
    </ProductGrid>
  );
}

function Perks() {
  return (
    <div className="bg-muted/50 grid gap-px overflow-hidden rounded-2xl border sm:grid-cols-2 lg:grid-cols-4">
      {PERKS.map(({ icon: Icon, title, body }) => (
        <div key={title} className="bg-card p-6">
          <span className="bg-brand-orange/10 text-brand-orange-deep grid size-10 place-items-center rounded-lg">
            <Icon className="size-5" />
          </span>
          <p className="mt-4 font-semibold">{title}</p>
          <p className="text-muted-foreground mt-1 text-sm">{body}</p>
        </div>
      ))}
    </div>
  );
}

function BulkCta({ whatsapp, minQty }) {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-20">
      <div className="from-brand-blue to-brand-navy relative overflow-hidden rounded-3xl bg-gradient-to-br px-6 py-12 text-white sm:px-12">
        <div className="bg-brand-orange/40 absolute -top-16 -right-16 size-64 rounded-full blur-3xl" />
        <div className="relative flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Buying {minQty}+ pieces for your business?</h2>
            <p className="mt-3 text-slate-200">
              Tell us the chip, quantity and any printing or encoding you need. We'll reply with bulk pricing and lead time.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {whatsapp && (
              <a
                href={whatsapp}
                target="_blank"
                rel="noreferrer"
                className="bg-brand-orange hover:bg-brand-orange-deep inline-flex h-12 items-center gap-2 rounded-lg px-6 font-semibold text-white shadow-lg transition-colors"
              >
                <MessageCircle className="size-4" /> WhatsApp us
              </a>
            )}
            <Link to="/contact" className="inline-flex h-12 items-center rounded-lg px-6 font-semibold ring-1 ring-white/40 transition-colors hover:bg-white/10">
              Other ways to reach us
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

export function HomePage() {
  usePageMeta(HOME_TITLE, HOME_DESCRIPTION);
  const site = useSiteInfo();
  const whatsapp = whatsappLink(site.whatsappNumber, "Hi WYR Technology, I'd like a bulk quote for: ");

  return (
    <>
      <Hero whatsapp={whatsapp} />
      <TrustStrip site={site} />

      <section className="mx-auto max-w-6xl px-4 pt-14">
        <SectionHeading
          eyebrow="Best sellers"
          title="More products customers buy most"
          action={
            <Link to="/products" className="text-primary inline-flex shrink-0 items-center gap-1 text-sm font-semibold hover:underline">
              View all <ArrowRight className="size-4" />
            </Link>
          }
        />
        <div className="mt-8">
          <MoreBestSellers />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pt-20">
        <SectionHeading eyebrow="Shop by need" title="What do you need it for?" />
        <div className="mt-8">
          <ShopByNeed />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pt-20">
        <SectionHeading eyebrow="Categories" title="Shop by category" />
        <div className="mt-8">
          <Categories />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pt-20">
        <SectionHeading eyebrow="Why WYR" title="Local stock, real support" />
        <div className="mt-8">
          <Perks />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pt-20">
        <SectionHeading eyebrow="Questions" title="Common questions about NFC, RFID and ordering" />
        <div className="mt-8">
          <FaqList faqs={homeFaqs(site)} />
        </div>
      </section>

      <BulkCta whatsapp={whatsapp} minQty={site.bulkQuoteMinQty} />
    </>
  );
}
