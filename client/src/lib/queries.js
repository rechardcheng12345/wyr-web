import { fetchCategories, fetchProduct, fetchProducts, get } from "@/lib/api";
import { TRADING_CATEGORY } from "@/lib/trading";

// The public pages' queries, shared by the pages and by the server renderer (entry-server.jsx),
// which fills the same keys so the browser starts with the data already on the page.

export const siteQuery = () => ({ queryKey: ["site"], queryFn: () => get("/api/site"), staleTime: Infinity });

export const categoriesQuery = () => ({ queryKey: ["categories"], queryFn: fetchCategories });

export const BEST_SELLER_COUNT = 12;
export const bestSellersQuery = () => ({
  queryKey: ["products", { pageSize: BEST_SELLER_COUNT }],
  queryFn: () => fetchProducts({ pageSize: BEST_SELLER_COUNT }),
});

export const productQuery = (slug) => ({ queryKey: ["product", slug], queryFn: () => fetchProduct(slug) });

export const PAGE_SIZE = 24;
export const SORTS = [
  // "" is the server default: best selling, or best match when searching. Old ?sort=popular links fall back to it.
  { value: "", label: "Best selling" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "newest", label: "Newest" },
];

/** What a /products URL asks for. */
export function listFilters(params) {
  return {
    category: params.get("category") ?? "",
    q: params.get("q") ?? "",
    page: Math.max(1, Math.floor(Number(params.get("page"))) || 1),
    sort: SORTS.some((s) => s.value === params.get("sort")) ? params.get("sort") : "",
  };
}

/** The first page of a category, as /products?category=<slug> shows it. */
export const categoryFilters = (category) => ({ category, q: "", page: 1, sort: "" });

/** The Trading Tools page shows its whole category; 100 is the API's largest page. */
export const TRADING_LIST = { category: TRADING_CATEGORY, pageSize: 100 };
export const tradingToolsQuery = () => ({ queryKey: ["products", TRADING_LIST], queryFn: () => fetchProducts(TRADING_LIST) });

export const productListQuery = (filters) => ({
  queryKey: ["products", filters],
  queryFn: () => fetchProducts({ ...filters, pageSize: PAGE_SIZE }),
});
