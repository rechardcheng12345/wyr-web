import { dehydrate, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import { CartProvider } from "@/lib/cart";
import { faqJsonLd, homeFaqs } from "@/lib/faq";
import { BEST_SELLER_COUNT, bestSellersQuery, categoriesQuery, listFilters, PAGE_SIZE, productListQuery, productQuery, siteQuery } from "@/lib/queries";
import { App } from "./App";

// Renders a public page to HTML inside the API server (server/src/ssr.js), so search engines and AI
// crawlers that don't run JavaScript see the same content as shoppers. main.jsx then hydrates it.
// `load` reads the data straight from the database: { site, categories, products(query), product(slug) }.

// Same JSON round trip as the API, so the server and the browser render from identical data.
const plain = (value) => JSON.parse(JSON.stringify(value));

async function pageData(url, load) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const wanted = [[siteQuery(), load.site()]];
  if (path === "/") wanted.push([bestSellersQuery(), load.products({ pageSize: String(BEST_SELLER_COUNT) })], [categoriesQuery(), load.categories()]);
  if (path === "/products") {
    const filters = listFilters(url.searchParams);
    wanted.push([productListQuery(filters), load.products({ ...filters, page: String(filters.page), pageSize: String(PAGE_SIZE) })], [categoriesQuery(), load.categories()]);
  }
  const slug = path.match(/^\/products\/([^/]+)$/)?.[1];
  if (slug) wanted.push([productQuery(decodeURIComponent(slug)), load.product(decodeURIComponent(slug))]);
  return Promise.all(wanted.map(async ([query, data]) => [query.queryKey, plain(await data)]));
}

export async function render(href, load) {
  const url = new URL(href, "http://localhost");
  const data = await pageData(url, load);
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

  const faqs = url.pathname === "/" ? homeFaqs(client.getQueryData(siteQuery().queryKey)) : data.find(([key]) => key[0] === "product")?.[1].faqs;
  const state = dehydrate(client);
  client.clear();
  return { html, head, state, jsonLd: [faqJsonLd(faqs)].filter(Boolean) };
}
