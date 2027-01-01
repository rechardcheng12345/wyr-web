import { useQuery } from "@tanstack/react-query";
import { ChevronRight, MessageCircle, RotateCcw, ShoppingCart, Truck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { BulkOrderCard } from "@/components/BulkOrderCard";
import { ErrorState } from "@/components/ErrorState";
import { FaqList } from "@/components/FaqList";
import { MarketplaceStrip } from "@/components/MarketplaceStrip";
import { ProductCard, ProductGrid, ProductImage } from "@/components/ProductCard";
import { QtyStepper } from "@/components/QtyStepper";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { trackAddToCart, trackViewItem } from "@/lib/analytics";
import { ApiError } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { categoryName, useLang, useLocalHref, useT } from "@/lib/i18n";
import { MS_PRODUCT_SLUGS } from "@/lib/locales";
import { MS_PRODUCTS, msProductDescription } from "@/lib/ms-content";
import { hourText } from "@/lib/policy-text";
import { lineTotal, savingPct, tierFor } from "@/lib/pricing";
import { productQuery } from "@/lib/queries";
import { shippingText, usePageMeta, useSiteInfo } from "@/lib/site";
import { productTitle } from "@/lib/titles";
import { TRADING_CATEGORY, TRADING_PATH } from "@/lib/trading";
import { cn, formatPrice, formatPriceRange, soldCount } from "@/lib/utils";
import { NotFoundPage } from "./NotFoundPage";

/** /ms/products/:slug. A product without Bahasa Malaysia text goes to its English page, as on the server. */
export function MsProductDetailPage() {
  const { slug = "" } = useParams();
  return MS_PRODUCT_SLUGS.includes(slug) ? <ProductDetailPage /> : <Navigate to={`/products/${slug}`} replace />;
}

export function ProductDetailPage() {
  const { slug = "" } = useParams();
  const { data, isPending, isError, error, refetch } = useQuery(productQuery(slug));

  if (isError) {
    if (error instanceof ApiError && error.status === 404) return <NotFoundPage />;
    return (
      <div className="mx-auto max-w-6xl px-4 py-10">
        <ErrorState onRetry={() => refetch()} />
      </div>
    );
  }
  if (isPending) return <DetailSkeleton />;
  // Keyed so variant/image selection resets when navigating between products.
  return <ProductView key={data.id} product={data} />;
}

export function isVariantPurchasable(v) {
  return v.tiers.length > 0 && v.stock != null && v.stock >= (v.minQty ?? 1);
}

function metaDescription(product, name) {
  const text = (product.description ?? "").replace(/\s+/g, " ").trim();
  const price = product.minPrice != null ? ` from ${formatPrice(product.minPrice)}` : "";
  if (!text) return `${name}${price}. Ready stock in Malaysia, ships from Kuala Lumpur.`;
  const full = `${name}${price}. ${text}`;
  return full.length <= 160 ? full : `${full.slice(0, 157).replace(/\s+\S*$/, "")}…`;
}

function ProductView({ product }) {
  const site = useSiteInfo();
  const lang = useLang();
  const t = useT();
  const localHref = useLocalHref();
  const name = product.displayName ?? product.name;
  // The Bahasa Malaysia page has its own text instead of the database's English description and questions.
  const ms = lang === "ms" ? MS_PRODUCTS[product.slug] : null;
  usePageMeta(ms?.title ?? productTitle(name, product.category?.name), ms ? msProductDescription(product.slug, product.minPrice) : metaDescription(product, name));
  const isTrading = product.category?.slug === TRADING_CATEGORY;
  const faqs = ms?.faqs ?? product.faqs;
  const galleryImages = product.images.filter((i) => i.variantId === null);
  // ?variant=<id> (used by Google Shopping links, see server/src/merchant-feed.js) preselects that variant.
  const [searchParams] = useSearchParams();
  const linked = product.variants.find((v) => String(v.id) === searchParams.get("variant") && isVariantPurchasable(v));
  const [variantId, setVariantId] = useState(linked?.id ?? (product.variants.length === 1 ? product.variants[0].id : null));
  const [imageUrl, setImageUrl] = useState(
    (linked && product.images.find((i) => i.variantId === linked.id)?.url) ?? galleryImages[0]?.url ?? product.images[0]?.url ?? null,
  );

  const variant = product.variants.find((v) => v.id === variantId) ?? null;

  // Once per product load (this view is keyed by product), not again when another option is picked.
  const viewTracked = useRef(false);
  useEffect(() => {
    if (viewTracked.current) return;
    viewTracked.current = true;
    trackViewItem({
      sku: variant?.sku ?? product.parentSku ?? product.variants[0]?.sku,
      name,
      variant: variant?.name,
      price: variant?.tiers[0]?.unitPrice ?? product.minPrice,
      qty: 1,
    });
  }, [product, variant, name]);

  function selectVariant(v) {
    if (!isVariantPurchasable(v)) return;
    setVariantId(v.id);
    const img = product.images.find((i) => i.variantId === v.id);
    if (img) setImageUrl(img.url);
  }

  const thumbs = galleryImages.length > 0 ? galleryImages : product.images;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <nav className="text-muted-foreground flex items-center gap-1 text-sm" aria-label={t("Breadcrumb")}>
        {isTrading ? (
          <Link to={TRADING_PATH} className="hover:text-foreground">
            Trading Tools
          </Link>
        ) : (
          <>
            <Link to="/products" className="hover:text-foreground">
              {t("Products")}
            </Link>
            {product.category?.slug && (
              <>
                <ChevronRight className="size-3.5" />
                <Link to={localHref(`/products?category=${product.category.slug}`)} className="hover:text-foreground">
                  {categoryName(product.category, lang)}
                </Link>
              </>
            )}
          </>
        )}
      </nav>

      <div className="mt-6 grid gap-10 md:grid-cols-2">
        <div>
          <div className="bg-card aspect-square overflow-hidden rounded-xl border">
            <ProductImage src={imageUrl} alt={name} priority sizes="(min-width: 1152px) 536px, (min-width: 768px) 46vw, 94vw" className="size-full" />
          </div>
          {thumbs.length > 1 && (
            <div className="mt-3 grid grid-cols-5 gap-2">
              {thumbs.slice(0, 10).map((img, i) => (
                <button
                  key={img.url}
                  type="button"
                  onClick={() => setImageUrl(img.url)}
                  className={cn(
                    "focus-visible:ring-ring/50 aspect-square overflow-hidden rounded-lg border-2 outline-none focus-visible:ring-[3px]",
                    img.url === imageUrl ? "border-primary" : "border-transparent hover:border-border",
                  )}
                  aria-label={t("Show photo {n}", { n: i + 1 })}
                >
                  <ProductImage src={img.url} alt={t("{name}, photo {n}", { name, n: i + 1 })} sizes="110px" className="size-full" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <div>
            <h1 className="text-2xl leading-tight font-bold tracking-tight md:text-3xl">{name}</h1>
            {ms && <p className="text-muted-foreground mt-1.5">{ms.tagline}</p>}
            {product.sold > 0 && (
              <p className="text-muted-foreground mt-1 text-sm" data-testid="sold-count">
                {t("{n} sold", { n: soldCount(product.sold) })}
              </p>
            )}
            <div className="mt-3 flex items-baseline gap-3">
              <VariantPrice product={product} variant={variant} />
            </div>
            {variant && <StockNote stock={variant.stock} minQty={variant.minQty} />}
            {product.productType === "digital" && (
              <Badge variant="secondary" className={cn("mt-3", variant && "ml-2")} data-testid="virtual-badge">
                {t("Virtual product · delivered by email")}
              </Badge>
            )}
            {site.shipping && product.productType !== "digital" && (
              <p className="text-muted-foreground mt-3 flex items-center gap-2 text-sm" data-testid="shipping-note">
                <Truck className="size-4 shrink-0" />
                <span>
                  {shippingText(site.shipping, lang)}
                  {site.shipping.freeThresholdRm != null && <> · {t("free from {amount}", { amount: formatPrice(site.shipping.freeThresholdRm) })}</>}
                </span>
              </p>
            )}
            {site.policies && (
              <p className="text-muted-foreground mt-1.5 flex items-center gap-2 text-sm" data-testid="returns-note">
                <RotateCcw className="size-4 shrink-0" />
                <span>
                  {t("Ships the same working day if paid before {hour}", { hour: hourText(site.policies.dispatchCutoffHour, lang) })} ·{" "}
                  <Link to="/returns" className="underline underline-offset-2">
                    {t("{days}-day returns", { days: site.policies.returnDays })}
                  </Link>{" "}
                  {t("for faulty or wrong items")}
                </span>
              </p>
            )}
          </div>

          {product.variants.length > 1 && (
            <div>
              <p className="text-sm font-medium">
                {t("Option")}
                {variant?.name && <span className="text-muted-foreground font-normal">: {variant.name}</span>}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {product.variants.map((v) => {
                  const soldOut = !isVariantPurchasable(v);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => selectVariant(v)}
                      aria-pressed={v.id === variantId}
                      disabled={soldOut}
                      data-testid="variant-option"
                      data-oos={soldOut ? "true" : undefined}
                      className={cn(
                        "focus-visible:ring-ring/50 rounded-lg border px-3 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-[3px]",
                        v.id === variantId ? "border-primary bg-primary/5 text-primary font-medium" : "hover:bg-accent",
                        soldOut && "bg-muted/60 text-muted-foreground cursor-not-allowed border-dashed hover:bg-muted/60",
                      )}
                    >
                      <span className={cn(soldOut && "line-through decoration-1")}>{v.name ?? v.sku}</span>
                      {soldOut && <span className="block text-[11px] font-medium">{t("Out of stock")}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <AddToCart key={variant?.id ?? "none"} product={product} variant={variant} image={imageUrl} />

          {product.productType !== "digital" && !isTrading && <BulkOrderCard itemName={name} />}

          {ms && <MsDescription ms={ms} slug={product.slug} />}
          {!ms && product.description && (
            <section className="border-t pt-6">
              <h2 className="text-lg font-semibold">Description</h2>
              <div className="text-muted-foreground mt-3 text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-line">{product.description}</div>
            </section>
          )}

          <MarketplaceStrip links={product.marketplaces} itemName={name} welcomeVoucher={site.welcomeVoucher} />
        </div>
      </div>

      {faqs?.length > 0 && (
        <section className="mt-16">
          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{t("Questions about this product")}</h2>
          <div className="mt-6">
            <FaqList faqs={faqs} />
          </div>
        </section>
      )}

      {product.related?.length > 0 && (
        <section className="mt-16" data-testid="related-products">
          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{t("More in {category}", { category: categoryName(product.category, lang) ?? t("this category") })}</h2>
          <div className="mt-6">
            <ProductGrid>
              {product.related.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </ProductGrid>
          </div>
        </section>
      )}
    </div>
  );
}

function MsDescription({ ms, slug }) {
  const t = useT();
  return (
    <section className="border-t pt-6" data-testid="ms-description">
      <h2 className="text-lg font-semibold">{t("Description")}</h2>
      <div className="text-muted-foreground mt-3 text-sm leading-relaxed">
        <p>{ms.intro}</p>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          {ms.highlights.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      </div>
      <h3 className="mt-6 font-semibold">{t("Specifications")}</h3>
      <dl className="mt-3 divide-y rounded-lg border text-sm">
        {ms.specs.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[2fr_3fr] gap-3 px-4 py-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Link to={`/products/${slug}`} hrefLang="en" className="text-primary mt-4 inline-block text-sm font-medium underline-offset-4 hover:underline">
        {t("Read the full description in English")}
      </Link>
    </section>
  );
}

function AddToCart({ product, variant, image }) {
  const cart = useCart();
  const t = useT();
  const minQty = variant?.minQty ?? 1;
  const [qty, setQty] = useState(minQty);
  const [added, setAdded] = useState(null);

  const inCart = variant ? (cart.items.find((i) => i.variantId === variant.id)?.qty ?? 0) : 0;
  const tiers = variant?.tiers ?? [];
  const basePrice = tiers[0]?.unitPrice ?? null;
  // stock null = no stock data yet, so it can't be sold here (only on the marketplaces).
  const minAdd = Math.max(1, minQty - inCart);
  const room = Math.max(0, (variant?.stock ?? 0) - inCart);
  const canAdd = room >= minAdd ? room : 0;
  const purchasable = variant != null && isVariantPurchasable(variant);
  const clampedQty = Math.max(minAdd, Math.min(qty, Math.max(canAdd, minAdd)));
  // Tiers go by the line's total quantity, so price what this cart line will become.
  const lineQty = inCart + clampedQty;
  const unit = tierFor(tiers, lineQty)?.unitPrice ?? basePrice ?? 0;
  const savePct = basePrice != null ? savingPct(basePrice, unit) : 0;
  const nextTier = tiers.find((t) => t.minQty > lineQty && t.minQty - inCart <= canAdd);

  function onAdd() {
    if (!variant || basePrice == null) return;
    const n = cart.add(
      {
        variantId: variant.id,
        productSlug: product.slug,
        productName: product.name,
        variantName: variant.name,
        sku: variant.sku,
        image,
        unitPrice: basePrice,
        tiers,
        stock: variant.stock ?? 0,
        minQty,
      },
      clampedQty,
    );
    if (n > 0) trackAddToCart({ sku: variant.sku, name: product.displayName ?? product.name, variant: variant.name, price: tierFor(tiers, inCart + n)?.unitPrice ?? basePrice, qty: n });
    setAdded(n);
    setQty(minQty);
  }

  if (!variant) {
    return <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">{t("Choose an option to add it to your cart.")}</p>;
  }

  const tierTable = tiers.length > 1 && <TierTable tiers={tiers} activeQty={purchasable ? lineQty : null} product={product} variant={variant} />;
  if (!purchasable) return tierTable || null;

  return (
    <div className="flex flex-col gap-4">
      {variant.quickQtys.length > 0 && (
        <div>
          <p className="text-sm font-medium">{t("Quantity (pieces)")}</p>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="quick-qtys">
            {[1, ...variant.quickQtys]
              .filter((q) => q >= minAdd)
              .map((q) => {
                const tierUnit = tierFor(tiers, inCart + q)?.unitPrice ?? basePrice;
                const pct = basePrice != null ? savingPct(basePrice, tierUnit) : 0;
                return (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQty(q)}
                    disabled={q > canAdd}
                    aria-pressed={clampedQty === q}
                    data-testid={`quick-${q}`}
                    className={cn(
                      "focus-visible:ring-ring/50 min-w-16 rounded-lg border px-3 py-1.5 text-sm transition-colors outline-none focus-visible:ring-[3px] disabled:opacity-40",
                      clampedQty === q ? "border-primary bg-primary/5 text-primary font-medium" : "hover:bg-accent",
                    )}
                  >
                    {t(q === 1 ? "{n} pc" : "{n} pcs", { n: q })}
                    {pct > 0 && (
                      <span className="block text-[11px] font-medium text-emerald-700" data-testid="quick-saving">
                        {t("{price}/pc · Save {pct}%", { price: formatPrice(tierUnit), pct })}
                      </span>
                    )}
                  </button>
                );
              })}
          </div>
        </div>
      )}
      {minQty > 1 && (
        <p className="text-muted-foreground -mt-2 text-xs" data-testid="min-qty-note">
          {t("Min. {n} pcs", { n: minQty })}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <QtyStepper value={clampedQty} min={minAdd} max={Math.max(canAdd, minAdd)} onChange={setQty} disabled={canAdd === 0} />
        <Button size="lg" className="flex-1" onClick={onAdd} disabled={canAdd === 0} data-testid="add-to-cart">
          <ShoppingCart />
          {t("Add to cart")}
        </Button>
      </div>

      {canAdd > 0 && (
        <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-4 py-3 text-sm" data-testid="live-price">
          <span>
            <span className="font-semibold">{formatPrice(unit)}</span>
            <span className="text-muted-foreground">
              {" "}
              {t("/ pc")} × {clampedQty}
            </span>
            {savePct > 0 && <span className="ml-2 font-medium text-emerald-700">{t("You save {pct}%", { pct: savePct })}</span>}
          </span>
          <span>
            {t("Total")} <span className="font-semibold">{formatPrice(lineTotal(unit, clampedQty))}</span>
          </span>
          {nextTier && basePrice != null && (
            <button
              type="button"
              className="text-primary w-full text-left text-sm font-medium underline-offset-4 hover:underline"
              onClick={() => setQty(nextTier.minQty - inCart)}
              data-testid="next-tier"
            >
              {t("Buy {n}, save {pct}%", { n: nextTier.minQty, pct: savingPct(basePrice, nextTier.unitPrice) })}
            </button>
          )}
          {inCart > 0 && tiers.length > 1 && (
            <span className="text-muted-foreground w-full text-xs">{t("Priced together with the {n} already in your cart.", { n: inCart })}</span>
          )}
        </div>
      )}

      {lineQty >= product.bulkQuote.minQty && <BulkQuoteLink product={product} variant={variant} qty={lineQty} prominent />}

      {tierTable}

      {canAdd === 0 && <p className="text-muted-foreground text-sm">{t("You already have all {n} available in your cart.", { n: inCart })}</p>}
      {added !== null && added > 0 && (
        <p className="text-sm text-emerald-700" role="status">
          {t("Added {n} to your cart.", { n: added })}{" "}
          <Link to="/cart" className="font-medium underline underline-offset-4">
            {t("View cart ({n})", { n: cart.count })}
          </Link>
        </p>
      )}
    </div>
  );
}

function TierTable({ tiers, activeQty, product, variant }) {
  const t = useT();
  const base = tiers[0].unitPrice;
  const active = activeQty != null ? tierFor(tiers, activeQty) : null;
  return (
    <div className="overflow-hidden rounded-lg border text-sm" data-testid="tier-table">
      <table className="w-full">
        <thead className="bg-muted/40 text-muted-foreground text-left text-xs">
          <tr>
            <th className="px-4 py-2 font-medium">{t("Quantity")}</th>
            <th className="px-4 py-2 font-medium">{t("Price per piece")}</th>
            <th className="px-4 py-2 text-right font-medium">{t("You save")}</th>
          </tr>
        </thead>
        <tbody>
          {tiers.map((tier, i) => {
            const upTo = tiers[i + 1]?.minQty;
            return (
              <tr key={tier.minQty} className={cn("border-t", tier === active && "bg-primary/5 font-medium")}>
                <td className="px-4 py-2">{upTo == null ? `${tier.minQty}+` : upTo - 1 === tier.minQty ? tier.minQty : `${tier.minQty}–${upTo - 1}`}</td>
                <td className="px-4 py-2">{formatPrice(tier.unitPrice)}</td>
                <td className="px-4 py-2 text-right text-emerald-700">{i === 0 ? "" : `${savingPct(base, tier.unitPrice)}%`}</td>
              </tr>
            );
          })}
          {tiers[tiers.length - 1].minQty < product.bulkQuote.minQty && (
            <tr className="border-t">
              <td className="px-4 py-2">{product.bulkQuote.minQty}+</td>
              <td className="px-4 py-2" colSpan={2}>
                <BulkQuoteLink product={product} variant={variant} qty={product.bulkQuote.minQty} />
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function BulkQuoteLink({ product, variant, qty, prominent }) {
  const t = useT();
  const { whatsappNumber } = product.bulkQuote;
  const label = t("Bulk / business quote");
  if (!whatsappNumber) return prominent ? null : <span className="text-muted-foreground">{t("{label}: contact us", { label })}</span>;
  const text = t("Hi WYR, I'd like a bulk quote for {qty}+ pcs of {item}.", { qty, item: `${product.name} (${variant.name ? `${variant.name}, ` : ""}SKU ${variant.sku})` });
  const href = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(text)}`;
  if (!prominent) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className="text-primary font-medium underline-offset-4 hover:underline">
        {t("{label} on WhatsApp", { label })}
      </a>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 hover:bg-emerald-100"
      data-testid="bulk-quote"
    >
      <MessageCircle className="size-5 shrink-0" />
      <span>
        <span className="font-semibold">{t("Buying {n} or more?", { n: product.bulkQuote.minQty })}</span> {t("Get a bulk / business quote on WhatsApp.")}
      </span>
    </a>
  );
}

function VariantPrice({ product, variant }) {
  const t = useT();
  if (!variant) {
    return <span className="text-2xl font-semibold">{formatPriceRange(product.minPrice, product.maxPrice)}</span>;
  }
  const onSale = variant.specialPrice != null && variant.price != null && variant.specialPrice < variant.price;
  const perPiece = variant.quickQtys.length > 0 || variant.tiers.length > 1;
  const lowest = variant.tiers.at(-1);
  return (
    <>
      <span className="text-2xl font-semibold">
        {formatPrice(onSale ? variant.specialPrice : variant.price)}
        {perPiece && <span className="text-muted-foreground text-base font-normal"> {t("/ pc")}</span>}
      </span>
      {onSale && <span className="text-muted-foreground text-base line-through">{formatPrice(variant.price)}</span>}
      {variant.tiers.length > 1 && lowest && (
        <span className="text-sm font-medium text-emerald-700">
          {t("as low as {price} / pc for {n}+", { price: formatPrice(lowest.unitPrice), n: lowest.minQty })}
        </span>
      )}
    </>
  );
}

function StockNote({ stock, minQty = 1 }) {
  const t = useT();
  if (stock == null) return null;
  if (stock < minQty) return <Badge variant="muted" className="mt-3">{t("Out of stock here, check the marketplaces")}</Badge>;
  return <Badge variant="success" className="mt-3">{stock < 10 ? t("Only {n} left", { n: stock }) : t("In stock")}</Badge>;
}

function DetailSkeleton() {
  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 md:grid-cols-2">
      <Skeleton className="aspect-square rounded-xl" />
      <div className="space-y-4">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-7 w-32" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    </div>
  );
}
