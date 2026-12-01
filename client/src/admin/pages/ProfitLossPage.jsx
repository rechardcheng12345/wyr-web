import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Info, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PageHeader } from "../components/PageHeader";
import { formatNumber, formatRM } from "../format";
import { periodLabel, periodOf, shift } from "../periods";
import { downloadPnl, getPnl } from "../services/pnlService";

// What the business kept in a period: sales from every channel, less cost of goods, fees, stock
// adjustments and expenses. Rules in server/src/pnl.js.

const KINDS = [
  ["month", "Month"],
  ["quarter", "Quarter"],
  ["year", "Year"],
  ["custom", "Custom"],
];
const CHANNEL_LABELS = { website: "Website", shopee: "Shopee", lazada: "Lazada", tiktok: "TikTok", b2b: "B2B invoices" };
const signedRM = (n) => (n == null ? "—" : n < 0 ? `−${formatRM(-n)}` : formatRM(n));
const pct = (n) => (n == null ? "—" : `${n}%`);

export function ProfitLossPage() {
  const [period, setPeriod] = useState(() => periodOf("month"));
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [productSort, setProductSort] = useState({ key: "revenue", dir: -1 });
  const [allProducts, setAllProducts] = useState(false);

  const previous = useMemo(() => shift(period, -1), [period]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    getPnl({ from: period.from, to: period.to, prevFrom: previous.from, prevTo: previous.to })
      .then((d) => !cancelled && setData(d))
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [period, previous]);

  const cur = data?.current;
  const prev = data?.previous;

  async function onDownload() {
    setDownloading(true);
    try {
      await downloadPnl(period.from, period.to);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  }

  const products = useMemo(() => {
    if (!cur) return [];
    const list = [...cur.products].sort((a, b) => productSort.dir * (((a[productSort.key] ?? -Infinity) > (b[productSort.key] ?? -Infinity)) - ((a[productSort.key] ?? -Infinity) < (b[productSort.key] ?? -Infinity))));
    return allProducts ? list : list.slice(0, 15);
  }, [cur, productSort, allProducts]);

  const sortHeader = (key, label) => (
    <button
      type="button"
      onClick={() => setProductSort((s) => (s.key === key ? { key, dir: -s.dir } : { key, dir: -1 }))}
      className="hover:text-foreground inline-flex items-center gap-1 uppercase"
    >
      {label}
      {productSort.key === key && (productSort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
    </button>
  );

  return (
    <>
      <PageHeader
        title="Profit & Loss"
        description="What the business kept: sales from every channel, less cost of goods, platform and gateway fees, stock adjustments and expenses. Malaysia time."
        actions={
          <Button variant="outline" onClick={onDownload} disabled={downloading || !cur}>
            {downloading ? <Loader2 className="animate-spin" /> : <Download />}
            Excel
          </Button>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="bg-card inline-flex rounded-lg border p-1">
          {KINDS.map(([k, label]) => (
            <button
              key={k}
              onClick={() => setPeriod(k === "custom" ? { ...period, kind: "custom" } : periodOf(k, period.from))}
              className={cn("rounded-md px-3 py-1.5 text-sm font-medium", period.kind === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
        {period.kind === "custom" ? (
          <div className="flex items-center gap-2 text-sm">
            <Input type="date" value={period.from} max={period.to} onChange={(e) => e.target.value && setPeriod((p) => ({ ...p, from: e.target.value }))} className="w-40 bg-white" aria-label="From" />
            <span className="text-muted-foreground">to</span>
            <Input type="date" value={period.to} min={period.from} onChange={(e) => e.target.value && setPeriod((p) => ({ ...p, to: e.target.value }))} className="w-40 bg-white" aria-label="To" />
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" onClick={() => setPeriod((p) => shift(p, -1))} aria-label="Previous period">
              <ChevronLeft />
            </Button>
            <span className="min-w-36 text-center font-semibold">{periodLabel(period)}</span>
            <Button variant="outline" size="icon" onClick={() => setPeriod((p) => shift(p, 1))} aria-label="Next period">
              <ChevronRight />
            </Button>
          </div>
        )}
        {loading && <Loader2 className="text-muted-foreground size-4 animate-spin" />}
      </div>

      {error && <p className="text-destructive mb-4 rounded-md bg-red-50 px-3 py-2 text-sm">{error}</p>}

      {cur && (
        <>
          <Warnings p={cur} />
          <div className="grid gap-6 xl:grid-cols-5">
            <Card className="xl:col-span-3">
              <CardContent className="p-5">
                <h2 className="font-semibold">Statement</h2>
                <p className="text-muted-foreground text-xs">
                  {periodLabel(period)} beside {periodLabel(previous)}
                </p>
                <table className="mt-4 w-full text-sm">
                  <thead className="text-muted-foreground text-xs font-semibold uppercase">
                    <tr className="border-b">
                      <th className="py-2 text-left" />
                      <th className="py-2 text-right">This period</th>
                      <th className="py-2 text-right">Previous</th>
                      <th className="py-2 text-right">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    <Line label="Sales: website" get={(p) => p.statement.sales.website} cur={cur} prev={prev} />
                    <Line label="Sales: Shopee" get={(p) => p.statement.sales.shopee} cur={cur} prev={prev} />
                    <Line label="Sales: Lazada" get={(p) => p.statement.sales.lazada} cur={cur} prev={prev} />
                    <Line label="Sales: TikTok" get={(p) => p.statement.sales.tiktok} cur={cur} prev={prev} />
                    <Line label="Sales: B2B invoices" get={(p) => p.statement.sales.b2b} cur={cur} prev={prev} />
                    <Line label="Shipping charged (website)" get={(p) => p.statement.shipping} cur={cur} prev={prev} />
                    <Line label="Total revenue" get={(p) => p.statement.revenue} cur={cur} prev={prev} total />
                    <Line label="Cost of goods sold" get={(p) => -p.statement.cogs} cur={cur} prev={prev} />
                    <Line label="Gross profit" get={(p) => p.statement.grossProfit} cur={cur} prev={prev} total note={pct(cur.statement.grossMargin)} />
                    <Line
                      label="Platform fees"
                      get={(p) => -p.statement.platformFees}
                      cur={cur}
                      prev={prev}
                      note={cur.statement.platformFeesEstimated ? `${formatRM(cur.statement.platformFeesEstimated)} estimated` : null}
                    />
                    <Line label="Payment gateway fees" get={(p) => -p.statement.gatewayFees} cur={cur} prev={prev} />
                    <Line label="Stock adjustments" get={(p) => p.statement.adjustments} cur={cur} prev={prev} />
                    {expenseCategories(cur, prev).map((c) => (
                      <Line key={c} label={`Expense: ${c}`} get={(p) => -(p.statement.expenses.find((e) => e.category === c)?.amount ?? 0)} cur={cur} prev={prev} />
                    ))}
                    {expenseCategories(cur, prev).length === 0 && <Line label="Expenses" get={() => 0} cur={cur} prev={prev} />}
                    <Line label="Net profit" get={(p) => p.statement.netProfit} cur={cur} prev={prev} total strong note={pct(cur.statement.netMargin)} />
                  </tbody>
                </table>
                <p className="text-muted-foreground mt-3 text-xs">
                  Add expenses on the{" "}
                  <Link to="/system/expenses" className="text-primary hover:underline">
                    Expenses
                  </Link>{" "}
                  page. Percentages are of total revenue.
                </p>
              </CardContent>
            </Card>

            <Card className="xl:col-span-2">
              <CardContent className="p-5">
                <h2 className="font-semibold">By channel</h2>
                <p className="text-muted-foreground text-xs">What each channel keeps from its sales, after cost of goods and its fees</p>
                <div className="mt-4 flex flex-col gap-3">
                  {cur.channels.map((c) => (
                    <div key={c.channel} className="rounded-lg border p-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium">{CHANNEL_LABELS[c.channel]}</span>
                        <span className={cn("font-semibold tabular-nums", c.profit < 0 && "text-red-700")}>{signedRM(c.profit)}</span>
                      </div>
                      <div className="bg-muted mt-2 h-2 overflow-hidden rounded-full">
                        <div className={cn("h-full rounded-full", (c.margin ?? 0) < 0 ? "bg-red-500" : "bg-primary")} style={{ width: `${Math.min(100, Math.max(0, Math.abs(c.margin ?? 0)))}%` }} />
                      </div>
                      <p className="text-muted-foreground mt-1.5 text-xs">
                        {formatNumber(c.orders)} sales · revenue {formatRM(c.revenue)} · cost {formatRM(c.cost)} · fees {formatRM(c.fees)}
                        {c.margin != null && ` · keeps RM ${c.margin.toFixed(2)} of every RM 100`}
                        {c.notCosted > 0 && <span className="text-amber-700"> · {c.notCosted} not costed</span>}
                      </p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="mt-6">
            <CardContent className="p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-semibold">By product</h2>
                  <p className="text-muted-foreground text-xs">Pieces, revenue and gross profit (before fees) across every channel. Packs count in pieces.</p>
                </div>
                {cur.products.length > 15 && (
                  <button type="button" onClick={() => setAllProducts((v) => !v)} className="text-primary text-sm font-medium hover:underline">
                    {allProducts ? "Show top 15" : `Show all ${cur.products.length}`}
                  </button>
                )}
              </div>
              <div className="mt-4 overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-muted-foreground text-left text-xs font-semibold tracking-wide uppercase">
                    <tr>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2 text-right">{sortHeader("qty", "Pieces")}</th>
                      <th className="px-3 py-2 text-right">{sortHeader("revenue", "Revenue")}</th>
                      <th className="px-3 py-2 text-right">{sortHeader("cost", "Cost")}</th>
                      <th className="px-3 py-2 text-right">{sortHeader("profit", "Gross profit")}</th>
                      <th className="px-3 py-2 text-right">{sortHeader("margin", "Margin")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {products.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-muted-foreground px-3 py-8 text-center">
                          No sales in this period.
                        </td>
                      </tr>
                    )}
                    {products.map((p) => (
                      <tr key={p.key}>
                        <td className="px-3 py-2">
                          {p.name}
                          {p.sku && <span className="text-muted-foreground block font-mono text-xs">{p.sku}</span>}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(p.qty)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatRM(p.revenue)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{p.cost == null ? <span className="text-xs text-amber-700">not costed</span> : formatRM(p.cost)}</td>
                        <td className={cn("px-3 py-2 text-right font-medium tabular-nums", p.profit < 0 && "text-red-700")}>{signedRM(p.profit)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{pct(p.margin)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}

function expenseCategories(cur, prev) {
  return [...new Set([...cur.statement.expenses.map((e) => e.category), ...(prev?.statement.expenses.map((e) => e.category) ?? [])])];
}

function Line({ label, get, cur, prev, total, strong, note }) {
  const a = get(cur);
  const b = prev ? get(prev) : null;
  const change = b == null ? null : Math.round((a - b) * 100) / 100;
  return (
    <tr className={cn(total && "border-t", strong && "border-t-2")}>
      <td className={cn("py-1.5", total && "font-semibold", strong && "text-base")}>
        {label}
        {note && <span className="text-muted-foreground ml-2 text-xs font-normal">{note}</span>}
      </td>
      <td className={cn("py-1.5 text-right tabular-nums", total && "font-semibold", strong && "text-base", a < 0 && strong && "text-red-700")}>{signedRM(a)}</td>
      <td className="text-muted-foreground py-1.5 text-right tabular-nums">{b == null ? "—" : signedRM(b)}</td>
      <td className={cn("py-1.5 text-right text-xs tabular-nums", change > 0 ? "text-emerald-700" : change < 0 ? "text-red-700" : "text-muted-foreground")}>
        {change == null || change === 0 ? "—" : `${change > 0 ? "+" : "−"}${formatRM(Math.abs(change))}`}
      </td>
    </tr>
  );
}

function Warnings({ p }) {
  const items = [];
  if (!p.costingStartedAt) items.push(["Costing hasn't started, so there's no cost of goods yet. Upload the opening cost sheet on ", "/system/costing", "Costing", "."]);
  else if (!p.fullyCosted) items.push([`Cost of goods only covers sales from ${new Date(p.costingStartedAt).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" })}, when costing started.`]);
  if (p.warnings.notCosted) items.push([`${p.warnings.notCosted} sales in this period have no cost of goods, so gross profit is overstated.`]);
  if (p.warnings.noCost || p.warnings.unknownSku) items.push([`${p.warnings.noCost} marketplace sales include items with no cost or an unknown SKU. See `, "/system/marketplace", "Marketplace Orders", "."]);
  if (p.warnings.feesEstimated) items.push([`${formatRM(p.warnings.feesEstimated)} of platform fees are estimates. Upload income reports on `, "/system/marketplace", "Marketplace Orders", " for the real figures."]);
  if (p.warnings.unpaidInvoices) items.push([`${formatRM(p.warnings.unpaidInvoices)} of B2B sales (${p.warnings.unpaidInvoiceCount} invoices) aren't paid yet; they count on the invoice date.`]);
  if (!items.length) return null;
  return (
    <div className="mb-6 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <Info className="mt-0.5 size-4 shrink-0" />
      <ul className="flex flex-col gap-1">
        {items.map(([text, to, link, after], i) => (
          <li key={i}>
            {text}
            {to && (
              <Link to={to} className="font-medium underline">
                {link}
              </Link>
            )}
            {after}
          </li>
        ))}
      </ul>
    </div>
  );
}
