import { dehydrate, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import { CartProvider } from "@/lib/cart";
import { faqJsonLd, homeFaqs } from "@/lib/faq";
import { langOf, MS_CATEGORY_SLUGS } from "@/lib/locales";
import { MS_PRODUCTS } from "@/lib/ms-content";
import { BEST_SELLER_COUNT, bestSellersQuery, categoriesQuery, categoryFilters, listFilters, PAGE_SIZE, productListQuery, productQuery, siteQuery, TRADING_LIST, tradingToolsQuery } from "@/lib/queries";
import { TRADING_PATH } from "@/lib/trading";
import { App } from "./App";

// Renders a public page to HTML inside the API server (server/src/ssr.js), so search engines and AI
// crawlers that don't run JavaScript see the same content as shoppers. main.jsx then hydrates it.
// `load` reads the data straight from the database: { site, categories, products(query), product(slug) }.

// Same JSON round trip as the API, so the server and the browser render from identical data.
const plain = (value) => JSON.parse(JSON.stringify(value));

const pathOf = (url) => url.pathname.replace(/\/+$/, "") || "/";

async function pageData(path, url, load) {
  const wanted = [[siteQuery(), load.site()]];
  if (path === "/" || path === "/ms") wanted.push([bestSellersQuery(), load.products({ pageSize: String(BEST_SELLER_COUNT) })], [categoriesQuery(), load.categories()]);
  if (path === TRADING_PATH) wanted.push([tradingToolsQuery(), load.products({ ...TRADING_LIST, pageSize: String(TRADING_LIST.pageSize) })]);
  const list = (filters) => [productListQuery(filters), load.products({ ...filters, page: String(filters.page), pageSize: String(PAGE_SIZE) })];
  if (path === "/products") wanted.push(list(listFilters(url.searchParams)), [categoriesQuery(), load.categories()]);
  const msCategory = MS_CATEGORY_SLUGS.find((slug) => path === `/ms/${slug}`);
  if (msCategory) wanted.push(list(categoryFilters(msCategory)));
  const slug = path.match(/^(?:\/ms)?\/products\/([^/]+)$/)?.[1];
  if (slug) wanted.push([productQuery(decodeURIComponent(slug)), load.product(decodeURIComponent(slug))]);
  return Promise.all(wanted.map(async ([query, data]) => [query.queryKey, plain(await data)]));
}

export async function render(href, load) {
  const url = new URL(href, "http://localhost");
  const path = pathOf(url);
  const lang = langOf(path);
  const data = await pageData(path, url, load);
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: false } } });
  for (const [key, value] of data) client.setQueryData(key, value);

  let html = renderToString(
    <StrictMode>
      <QueryClientProvider client={client}>
        <CartProvider>
          <StaticRouter location={url.pathname + url.search}>
            <App />
          </StaticRouter>
        </CartProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
  // React puts preload links for eager images in front of the markup; they belong in <head>.
  let head = "";
  html = html.replace(/^(?:<link\b[^>]*>)+/, (links) => {
    head = links;
    return "";
  });

  const product = data.find(([key]) => key[0] === "product")?.[1];
  const faqs = path === "/" || path === "/ms" ? homeFaqs(client.getQueryData(siteQuery().queryKey), lang) : ((lang === "ms" && MS_PRODUCTS[product?.slug]?.faqs) || product?.faqs);
  const state = dehydrate(client);
  client.clear();
  return { html, head, state, jsonLd: [faqJsonLd(faqs)].filter(Boolean) };
}
