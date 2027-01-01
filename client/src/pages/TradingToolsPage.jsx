import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ErrorState } from "@/components/ErrorState";
import { ProductCard, ProductCardSkeleton, ProductGrid } from "@/components/ProductCard";
import { tradingToolsQuery } from "@/lib/queries";
import { usePageMeta } from "@/lib/site";
import { TRADING_DESCRIPTION, TRADING_TITLE } from "@/lib/titles";

/** The MetaTrader robots and indicators, kept apart from the NFC/RFID catalogue (lib/trading.js). */
export function TradingToolsPage() {
  usePageMeta(TRADING_TITLE, TRADING_DESCRIPTION);
  const { data, isPending, isError, refetch } = useQuery(tradingToolsQuery());

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="text-3xl font-bold tracking-tight">Trading Tools</h1>
      <p className="text-muted-foreground mt-1 text-sm">{data ? `${data.total} product${data.total === 1 ? "" : "s"}` : " "}</p>
      <p className="text-muted-foreground mt-5 max-w-3xl leading-relaxed" data-testid="trading-intro">
        This is WYR's separate catalogue of digital trading software: Expert Advisors (EAs) and indicators for MetaTrader 4 and MetaTrader 5. They are files sent to you by email, with help
        setting them up, and are separate from our RFID and NFC hardware. Check that a product is made for your MetaTrader version before you buy. Looking for tags, cards or readers?{" "}
        <Link to="/products" className="text-foreground underline underline-offset-4">
          Shop NFC and RFID products
        </Link>
        .
      </p>

      <div className="mt-8">
        {isError ? (
          <ErrorState onRetry={() => refetch()} />
        ) : isPending ? (
          <ProductGrid>
            {Array.from({ length: 8 }, (_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </ProductGrid>
        ) : data.items.length === 0 ? (
          <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-12 text-center">No trading tools are listed right now.</p>
        ) : (
          <ProductGrid>
            {data.items.map((p) => (
              <ProductCard key={p.id} product={p} heading="h2" />
            ))}
          </ProductGrid>
        )}
      </div>
    </div>
  );
}
