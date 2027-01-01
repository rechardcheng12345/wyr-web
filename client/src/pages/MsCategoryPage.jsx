import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { BulkOrderCard } from "@/components/BulkOrderCard";
import { ErrorState } from "@/components/ErrorState";
import { ProductCard, ProductCardSkeleton, ProductGrid } from "@/components/ProductCard";
import { useT } from "@/lib/i18n";
import { enPathFor, MS_CATEGORY_SLUGS } from "@/lib/locales";
import { MS_CATEGORIES } from "@/lib/ms-content";
import { categoryFilters, productListQuery } from "@/lib/queries";
import { usePageMeta } from "@/lib/site";
import { cn } from "@/lib/utils";
import { NotFoundPage } from "./NotFoundPage";

/** /ms/<category>: a category's first page in Bahasa Malaysia. Searching and sorting stay on /products. */
export function MsCategoryPage() {
  const { category } = useParams();
  return MS_CATEGORY_SLUGS.includes(category) ? <CategoryView category={category} /> : <NotFoundPage />;
}

function CategoryView({ category }) {
  const t = useT();
  const text = MS_CATEGORIES[category];
  usePageMeta(text.title, text.description);
  const { data, isPending, isError, refetch } = useQuery(productListQuery(categoryFilters(category)));

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="text-3xl font-bold tracking-tight">{text.name}</h1>
      <p className="text-muted-foreground mt-1 text-sm">{data ? t(data.total === 1 ? "{n} product" : "{n} products", { n: data.total }) : " "}</p>
      <p className="text-muted-foreground mt-5 max-w-3xl leading-relaxed" data-testid="category-intro">
        {text.intro}
      </p>

      <nav className="mt-6 flex flex-wrap gap-2" aria-label={t("Filter by category")}>
        {MS_CATEGORY_SLUGS.map((slug) => (
          <Link
            key={slug}
            to={`/ms/${slug}`}
            aria-current={slug === category ? "page" : undefined}
            className={cn(
              "focus-visible:ring-ring/50 rounded-full border px-3.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-[3px]",
              slug === category ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-accent",
            )}
          >
            {MS_CATEGORIES[slug].name}
          </Link>
        ))}
      </nav>

      <div className="mt-8">
        {isError ? (
          <ErrorState onRetry={() => refetch()} />
        ) : isPending ? (
          <ProductGrid>
            {Array.from({ length: 8 }, (_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </ProductGrid>
        ) : (
          <ProductGrid>
            {data.items.map((p) => (
              <ProductCard key={p.id} product={p} heading="h2" />
            ))}
          </ProductGrid>
        )}
      </div>
      {data && data.total > data.items.length && (
        <Link to={enPathFor(`/ms/${category}`)} hrefLang="en" className="text-primary mt-6 inline-block text-sm font-semibold hover:underline">
          {t("See all {n} products in English", { n: data.total })}
        </Link>
      )}

      <div className="mt-14 max-w-3xl">
        <BulkOrderCard />
      </div>
    </div>
  );
}
