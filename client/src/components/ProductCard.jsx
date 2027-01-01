import { ImageOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { categoryName, useLang, useLocalHref, useT } from "@/lib/i18n";
import { formatPrice, soldCount } from "@/lib/utils";

// Shopee's image CDN makes smaller WebP copies on request; the originals are up to 500 KB each.
const SHOPEE_IMAGE = /^https:\/\/cf\.shopee\.com\.my\/file\/[\w-]+$/;
const WIDTHS = [320, 450, 800];
const resized = (src, width) => `${src}@resize_w${width}_nl.webp`;

const CARD_SIZES = "(min-width: 1024px) 270px, (min-width: 640px) 33vw, 50vw";

/** `sizes`: how wide the image is shown, so the browser fetches the smallest copy that is sharp enough. */
export function ProductImage({ src, alt, className, loading = "lazy", sizes = CARD_SIZES, priority = false }) {
  // Falls back to the original if Shopee ever stops serving the smaller copies.
  const [failed, setFailed] = useState(null);
  const small = SHOPEE_IMAGE.test(src ?? "") && failed !== src;
  const ref = useRef(null);
  useEffect(() => {
    // An image that failed before React started sends no error event any more.
    const img = ref.current;
    if (small && img?.complete && img.currentSrc && img.naturalWidth === 0) setFailed(src);
  }, [small, src]);

  if (!src) {
    return (
      <div className={`bg-muted text-muted-foreground grid place-items-center ${className ?? ""}`}>
        <ImageOff className="size-8" />
      </div>
    );
  }
  return (
    <img
      ref={ref}
      // Shopee CDN images; no-referrer avoids hotlink checks. Set before src so it applies to the request.
      referrerPolicy="no-referrer"
      loading={priority ? "eager" : loading}
      fetchPriority={priority ? "high" : undefined}
      sizes={small ? sizes : undefined}
      srcSet={small ? WIDTHS.map((w) => `${resized(src, w)} ${w}w`).join(", ") : undefined}
      // Only used by browsers and crawlers that ignore srcSet.
      src={small ? resized(src, priority ? 450 : 320) : src}
      onError={small ? () => setFailed(src) : undefined}
      alt={alt}
      width="450"
      height="450"
      className={`object-cover ${className ?? ""}`}
    />
  );
}

/** `heading`: h2 where the cards sit directly under the page title, h3 under a section heading. */
export function ProductCard({ product, heading: Heading = "h3" }) {
  const { slug, image, minPrice, maxPrice, inStock, category, variantCount } = product;
  const name = product.displayName ?? product.name;
  const lang = useLang();
  const t = useT();
  const localHref = useLocalHref();
  return (
    <Link to={localHref(`/products/${slug}`)} className="group focus-visible:outline-none">
      <Card className="h-full overflow-hidden transition-shadow group-hover:shadow-md group-focus-visible:ring-ring/50 group-focus-visible:ring-[3px]">
        <div className="relative aspect-square overflow-hidden">
          <ProductImage src={image} alt={name} className="size-full transition-transform duration-300 group-hover:scale-[1.03]" />
          {!inStock && (
            <Badge variant="muted" className="absolute top-2 left-2 bg-white/90" data-testid="oos-badge">
              {t("Out of stock")}
            </Badge>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-3">
          {category?.name && <p className="text-muted-foreground text-xs">{categoryName(category, lang)}</p>}
          <Heading className="line-clamp-2 text-sm leading-snug font-medium">{name}</Heading>
          <p className="mt-auto pt-1 text-base font-semibold">
            {maxPrice != null && minPrice != null && maxPrice > minPrice && <span className="text-muted-foreground text-xs font-normal">{t("from ")}</span>}
            {formatPrice(minPrice)}
            {variantCount > 1 && <span className="text-muted-foreground ml-1.5 text-xs font-normal">· {t("{n} options", { n: variantCount })}</span>}
          </p>
          {product.sold > 0 && (
            <p className="text-muted-foreground text-xs" data-testid="sold-count">
              {t("{n} sold", { n: soldCount(product.sold) })}
            </p>
          )}
        </div>
      </Card>
    </Link>
  );
}

export function ProductCardSkeleton() {
  return (
    <Card className="overflow-hidden">
      <Skeleton className="aspect-square rounded-none" />
      <div className="space-y-2 p-3">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-5 w-1/4" />
      </div>
    </Card>
  );
}

export function ProductGrid({ children }) {
  return <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{children}</div>;
}
