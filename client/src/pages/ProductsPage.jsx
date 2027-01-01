import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { ErrorState } from "@/components/ErrorState";
import { ProductCard, ProductCardSkeleton, ProductGrid } from "@/components/ProductCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchProducts } from "@/lib/api";
import { CATEGORY_INTROS } from "@/lib/category-intros";
import { categoriesQuery, listFilters, PAGE_SIZE, productListQuery, SORTS } from "@/lib/queries";
import { usePageMeta, useSiteInfo, whatsappLink } from "@/lib/site";
import { listDescription, listTitle } from "@/lib/titles";
import { TRADING_CATEGORY, TRADING_PATH } from "@/lib/trading";
import { cn } from "@/lib/utils";

export function ProductsPage() {
  const [params] = useSearchParams();
  // The trading category has its own page; the server sends a 301 for the same address (seo.js).
  if (params.get("category") === TRADING_CATEGORY) return <Navigate to={TRADING_PATH} replace />;
  return <ProductList />;
}

function ProductList() {
  const [params, setParams] = useSearchParams();
  const filters = listFilters(params);
  const { category, q, page, sort } = filters;

  // Local input state, pushed to the URL after a short pause.
  const [search, setSearch] = useState(q);
  useEffect(() => setSearch(q), [q]);
  useEffect(() => {
    if (search.trim() === q) return;
    const t = setTimeout(() => update({ q: search.trim(), page: "" }), 300);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  function merge(prev, next) {
    const merged = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(next)) {
      if (v) merged.set(k, v);
      else merged.delete(k);
    }
    return merged;
  }
  function update(next) {
    setParams((prev) => merge(prev, next), { replace: "q" in next });
  }
  // Categories and pages are real links, so search engines can follow them to every product.
  function hrefFor(next) {
    const query = merge(params, next).toString();
    return query ? `/products?${query}` : "/products";
  }
  const pageHref = (n) => hrefFor({ page: n > 1 ? String(n) : "" });

  const site = useSiteInfo();
  const categories = useQuery(categoriesQuery());
  const products = useQuery({ ...productListQuery(filters), placeholderData: keepPreviousData });
  const isEmpty = products.data?.items.length === 0;
  const popular = useQuery({
    queryKey: ["products", "popular"],
    queryFn: () => fetchProducts({ sort: "popular", pageSize: 12 }),
    enabled: Boolean(isEmpty),
  });

  const popularInStock = (popular.data?.items ?? []).filter((p) => p.inStock).slice(0, 4);
  const activeCategory = categories.data?.find((c) => c.slug === category);
  usePageMeta(listTitle(activeCategory, page), listDescription(activeCategory, page));
  const intro = page === 1 && !q ? CATEGORY_INTROS[activeCategory?.slug] : null;
  const totalPages = products.data ? Math.max(1, Math.ceil(products.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{activeCategory?.name ?? "All products"}{page > 1 && `, page ${page}`}</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {products.data ? `${products.data.total} product${products.data.total === 1 ? "" : "s"}` : " "}
            {q && <> matching “{q}”</>}
          </p>
          {q && products.data?.fuzzy && (
            <p className="text-muted-foreground mt-1 text-sm" data-testid="fuzzy-note">
              No exact match, so these are the closest results.
            </p>
          )}
        </div>
        <div className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
          <select
            value={sort}
            onChange={(e) => update({ sort: e.target.value, page: "" })}
            aria-label="Sort products"
            className="border-input h-9 rounded-md border bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
          >
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.value === "" && q ? "Best match" : s.label}
              </option>
            ))}
          </select>
        <div className="relative w-full md:w-80">
          <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products, e.g. NTAG215 sticker" maxLength={100} className="pr-9 pl-9" aria-label="Search products" />
          {search && (
            <button type="button" onClick={() => setSearch("")} className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2.5 -translate-y-1/2" aria-label="Clear search">
              <X className="size-4" />
            </button>
          )}
        </div>
        </div>
      </div>

      {intro && (
        <p className="text-muted-foreground mt-5 max-w-3xl leading-relaxed" data-testid="category-intro">
          {intro}
        </p>
      )}

      <nav className="mt-6 flex flex-wrap gap-2" aria-label="Filter by category">
        <CategoryChip active={!category} to={hrefFor({ category: "", page: "" })}>
          All
        </CategoryChip>
        {categories.data
          ?.filter((c) => c.productCount > 0 && c.slug && c.slug !== TRADING_CATEGORY)
          .map((c) => (
            <CategoryChip key={c.id} active={c.slug === category} to={hrefFor({ category: c.slug, page: "" })}>
              {c.name}
            </CategoryChip>
          ))}
      </nav>

      <div className={cn("mt-8 transition-opacity", products.isPlaceholderData && "opacity-60")}>
        {products.isError ? (
          <ErrorState onRetry={() => products.refetch()} />
        ) : products.isPending ? (
          <ProductGrid>
            {Array.from({ length: 8 }, (_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </ProductGrid>
        ) : products.data.items.length === 0 ? (
          <div data-testid="no-results">
            <div className="text-muted-foreground rounded-xl border border-dashed px-4 py-12 text-center">
              <p className="text-foreground font-medium">{q ? <>No products found for “{q}”</> : "No products found"}</p>
              <p className="mt-1 text-sm">Check the spelling, try a shorter word such as “NTAG215” or “reader”, or pick another category.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setParams({})}>
                  Show all products
                </Button>
                {site.whatsappNumber && (
                  <Button variant="outline" size="sm" asChild>
                    <a href={whatsappLink(site.whatsappNumber, `Hi WYR, I'm looking for: ${q || "a product"}`)} target="_blank" rel="noreferrer">
                      Ask us on WhatsApp
                    </a>
                  </Button>
                )}
              </div>
            </div>
            {popularInStock.length > 0 && (
              <div className="mt-10">
                <h2 className="mb-4 text-lg font-semibold">Popular products</h2>
                <ProductGrid>
                  {popularInStock.map((p) => (
                    <ProductCard key={p.id} product={p} />
                  ))}
                </ProductGrid>
              </div>
            )}
          </div>
        ) : (
          <ProductGrid>
            {products.data.items.map((p) => (
              <ProductCard key={p.id} product={p} heading="h2" />
            ))}
          </ProductGrid>
        )}
      </div>

      {totalPages > 1 && (
        <nav className="mt-10 flex items-center justify-center gap-3" aria-label="Pagination">
          <PageLink to={page > 1 && pageHref(page - 1)} rel="prev">
            <ChevronLeft /> Previous
          </PageLink>
          <span className="text-muted-foreground text-sm">
            Page {page} of {totalPages}
          </span>
          <PageLink to={page < totalPages && pageHref(page + 1)} rel="next">
            Next <ChevronRight />
          </PageLink>
        </nav>
      )}

      <p className="text-muted-foreground mt-14 border-t pt-6 text-center text-sm">
        Looking for MetaTrader EAs & Indicators?{" "}
        <Link to={TRADING_PATH} className="hover:text-foreground inline-flex items-center gap-1 font-medium underline underline-offset-4" data-testid="trading-tools-link">
          Browse Trading Tools <ArrowRight className="size-3.5" />
        </Link>
      </p>
    </div>
  );
}

function PageLink({ to, rel, children }) {
  if (!to) {
    return (
      <Button variant="outline" size="sm" disabled>
        {children}
      </Button>
    );
  }
  return (
    <Button variant="outline" size="sm" asChild>
      <Link to={to} rel={rel}>
        {children}
      </Link>
    </Button>
  );
}

function CategoryChip({ active, to, children }) {
  return (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      className={cn(
        "focus-visible:ring-ring/50 rounded-full border px-3.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-[3px]",
        active ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-accent",
      )}
    >
      {children}
    </Link>
  );
}
