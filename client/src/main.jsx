import { hydrate, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { CartProvider } from "@/lib/cart";
import { App } from "./App";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: false },
  },
});

const root = document.getElementById("root");
// Public pages arrive already rendered, with the data they were made from (server/src/seo.js).
const state = window.__WYR_STATE__;
const hydrating = Boolean(state) && root.hasChildNodes();
if (state) hydrate(queryClient, state);

const app = (
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <CartProvider hydrating={hydrating}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </CartProvider>
    </QueryClientProvider>
  </StrictMode>
);

if (hydrating) hydrateRoot(root, app);
else createRoot(root).render(app);
