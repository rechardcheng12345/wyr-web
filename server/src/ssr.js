// Runs the client's server bundle (client/src/entry-server.jsx, built to client/dist-ssr) to turn a
// public page into HTML. Rendering is an extra: whenever it can't run, the caller sends the plain app
// shell and the browser renders the page, as it did before.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SERVER_ROOT } from "./env.js";
import { listCategories } from "./routes/categories.js";
import { findProductDetail, listProducts } from "./routes/products.js";
import { siteInfo } from "./site-info.js";

const ENTRY = path.resolve(SERVER_ROOT, "../client/dist-ssr/entry-server.js");

let bundle = null;
function loadBundle() {
  bundle ??= (async () => {
    if (!fs.existsSync(ENTRY)) {
      console.warn(`[warn] server renderer not found at ${ENTRY}; pages are sent without content. Run "npm run client:build".`);
      return null;
    }
    return import(pathToFileURL(ENTRY).href);
  })().catch((err) => {
    console.error("[ssr] could not load the server renderer:", err);
    return null;
  });
  return bundle;
}

/** `product`: the page's product when the caller has already read it. Returns { html, head, state, jsonLd }, or null. */
export async function renderApp(url, { product } = {}) {
  const entry = await loadBundle();
  if (!entry) return null;
  const load = {
    site: siteInfo,
    categories: listCategories,
    products: listProducts,
    product: async (slug) => product ?? (await findProductDetail(slug))?.product ?? null,
  };
  // One more try after a moment: a brief database error shouldn't give a crawler an empty page.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await entry.render(url, load);
    } catch (err) {
      console.error(`[ssr] rendering ${url} failed (try ${attempt} of 2):`, err);
      if (attempt === 1) await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  return null;
}
