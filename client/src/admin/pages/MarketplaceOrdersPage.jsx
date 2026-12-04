import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Download, FileSpreadsheet, FileUp, Info, Loader2, RefreshCw, Search } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Select } from "../components/FormField";
import { Modal } from "../components/Modal";
import { PageHeader } from "../components/PageHeader";
import { StatCard } from "../components/StatCard";
import { formatNumber, formatRM } from "../format";
import { FeeReportDialog } from "../components/FeeReportDialog";
import { downloadFeeSheet, getFeeRates, importFeeSheet, listMarketplaceOrders } from "../services/marketplaceService";

// Synced Shopee/Lazada/TikTok orders with what each one made: sales, cost (from the costing ledger),
// fees (real when sent with the order, otherwise estimated from the rates) and profit.
// Money rules live in server/src/fees.js.

const PLATFORMS = { shopee: "Shopee", lazada: "Lazada", tiktok: "TikTok" };
const STATUS = {
  unpaid: { label: "Unpaid", className: "bg-slate-100 text-slate-700" },
  paid: { label: "Paid", className: "bg-blue-50 text-blue-700" },
  shipped: { label: "Shipped", className: "bg-indigo-50 text-indigo-700" },
  delivered: { label: "Delivered · awaiting confirm", className: "bg-teal-50 text-teal-700" },
  completed: { label: "Completed", className: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: "Cancelled", className: "bg-red-50 text-red-700" },
  returned: { label: "Returned", className: "bg-amber-50 text-amber-800" },
};
const FEE_LABELS = {
  commission: "Commission",
  transaction: "Transaction fee",
  service: "Service programmes",
  promotion: "Promotion / campaign charges",
  affiliate: "Affiliate commission",
  shipping: "Shipping paid by you",
  sellerVoucher: "Your voucher",
  other: "Other",
};
const PAGE_SIZES = [25, 50, 100, 200];
const plural = (n, word) => `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;
const signedRM = (n) => (n < 0 ? `−${formatRM(-n)}` : formatRM(n));
const dateTime = (iso) => new Date(iso).toLocaleString("en-MY", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function StatusPill({ status }) {
  const s = STATUS[status] ?? { label: status, className: "bg-muted" };
  return <span className={`rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${s.className}`}>{s.label}</span>;
}

function FeeSourceTag({ source, final }) {
  if (source === "estimate")
    return (
      <span className="rounded bg-amber-100 px-1 py-px text-[10px] font-semibold text-amber-800 uppercase" title="Estimated from the fee rates">
        est.
      </span>
    );
  if (source === "report")
    return (
      <span className="rounded bg-emerald-100 px-1 py-px text-[10px] font-semibold text-emerald-800 uppercase" title="Actual, from an uploaded income report">
        report
      </span>
    );
  if (source === "sync" && final === false)
    return (
      <span className="rounded bg-amber-50 px-1 py-px text-[10px] font-semibold text-amber-700 uppercase" title="Sent by your pump, which says they aren't final yet (e.g. Shopee escrow before completion)">
        pushed · not final
      </span>
    );
  if (source === "sync")
    return (
      <span
        className="rounded bg-emerald-50 px-1 py-px text-[10px] font-semibold text-emerald-700 uppercase"
        title={final ? "Sent by your pump as final" : "Sent by your pump (it didn't say whether they're final)"}
      >
        {final ? "pushed · final" : "pushed"}
      </span>
    );
  return null;
}

const INITIAL_FILTERS = { q: "", platform: "", status: "", from: "", to: "", problem: "" };

export function MarketplaceOrdersPage() {
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [data, setData] = useState(null);
  const [rates, setRates] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(() => new Set());
  const [sheetFile, setSheetFile] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const sheetInput = useRef(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const [orders, feeRates] = await Promise.all([listMarketplaceOrders({ ...filters, page, pageSize }), getFeeRates()]);
      setData(orders);
      setRates(feeRates);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  }, [filters, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  // Search as you type, a moment after the last key.
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.q === search.trim() ? f : { ...f, q: search.trim() }));
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const setFilter = (key) => (e) => {
    setFilters((f) => ({ ...f, [key]: e.target.value }));
    setPage(1);
  };

  async function onDownloadSheet() {
    setDownloading(true);
    try {
      await downloadFeeSheet();
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  }

  const toggle = (id) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const s = data?.summary;
  const anyFilter = Boolean(search.trim()) || Object.values(filters).some((v) => v !== "");
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  // Percentage rates entered for some platform (the RM 1 fulfillment fee per order is a default, not "set").
  const defaultsSet = rates && Object.values(rates.defaults).some((r) => r.commission || r.transaction || r.service || r.promotion);

  return (
    <>
      <PageHeader
        title="Marketplace Orders"
        description="Shopee, Lazada and TikTok orders pushed to the site, with what each made after cost and fees. Fees are actual from an income report or your pump, otherwise estimated from the fee rates."
        actions={
          <>
            <Button
              onClick={() => {
                setNotice("");
                setReportOpen(true);
              }}
            >
              <FileUp />
              Upload income report
            </Button>
            <Button variant="outline" onClick={onDownloadSheet} disabled={downloading}>
              {downloading ? <Loader2 className="animate-spin" /> : <Download />}
              Fee rates sheet
            </Button>
            <Button variant="outline" onClick={() => sheetInput.current.click()}>
              <FileSpreadsheet />
              Upload fee rates
            </Button>
            <input
              ref={sheetInput}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              tabIndex={-1}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) {
                  setNotice("");
                  setSheetFile(file);
                }
              }}
            />
            <Button variant="outline" onClick={load} disabled={isLoading} aria-label="Refresh">
              <RefreshCw className={cn(isLoading && "animate-spin")} />
            </Button>
          </>
        }
      />

      {notice && (
        <p role="status" className="mb-4 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {notice}
        </p>
      )}
      {error && <p className="text-destructive mb-4 rounded-md bg-red-50 px-3 py-2 text-sm">{error}</p>}

      {rates && !defaultsSet && (
        <Notice tone="amber">
          Fee rates aren't set, so orders without real fees only carry the RM 1 fulfillment fee and profit looks higher than it is. Set each platform's rates in{" "}
          <Link to="/system/static" className="font-medium underline">
            Settings › Marketplace fees
          </Link>{" "}
          and each product's own commission with the fee rates sheet.
        </Notice>
      )}
      {data && !data.costingStartedAt && (
        <Notice tone="blue">
          Costing hasn't started, so orders show no cost or profit yet. Upload the opening cost sheet on{" "}
          <Link to="/system/costing" className="font-medium underline">
            Costing
          </Link>
          .
        </Notice>
      )}

      {s && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Sales" value={formatRM(s.revenue)} hint={`${plural(s.sold, "order")} sold · ${plural(s.orders, "order")} in view`} />
          <StatCard label="Cost of goods" value={formatRM(s.cost)} hint={s.missingCost || s.notCosted ? `${s.missingCost + s.notCosted} sold orders not fully costed` : "From the costing ledger"} />
          <StatCard label="Platform fees" value={formatRM(s.fees)} hint={s.feesEstimated ? `${formatRM(s.feesEstimated)} of it estimated or not final` : "All final"} />
          <StatCard label="Profit after fees" value={signedRM(s.profit)} hint={s.margin == null ? "No sales" : `${s.margin}% of sales`} />
        </div>
      )}

      <div className="mb-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_9rem_9rem_9rem_9rem] md:items-center">
        <div className="relative">
          <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input placeholder="Order number, SKU or buyer" value={search} onChange={(e) => setSearch(e.target.value)} className="bg-white pl-9" aria-label="Search orders" />
        </div>
        <Select value={filters.platform} onChange={setFilter("platform")} className="bg-white" aria-label="Platform">
          <option value="">All platforms</option>
          {Object.entries(PLATFORMS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Select value={filters.status} onChange={setFilter("status")} className="bg-white" aria-label="Status">
          <option value="">All statuses</option>
          {Object.entries(STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
        <Input type="date" value={filters.from} onChange={setFilter("from")} className="bg-white" aria-label="From date" title="Ordered from" />
        <Input type="date" value={filters.to} onChange={setFilter("to")} className="bg-white" aria-label="To date" title="Ordered until" />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={filters.problem === "unmatched"} onChange={(e) => setFilter("problem")({ target: { value: e.target.checked ? "unmatched" : "" } })} className="accent-primary size-4" />
          Unknown SKUs only{s?.unmatched ? ` (${s.unmatched})` : ""}
        </label>
        {anyFilter && (
          <button
            type="button"
            className="text-primary font-medium hover:underline"
            onClick={() => {
              setFilters(INITIAL_FILTERS);
              setSearch("");
              setPage(1);
            }}
          >
            Clear filters
          </button>
        )}
        {s?.unmatched > 0 && (
          <Link to="/system/inventory" className="ml-auto inline-flex items-center gap-1 text-amber-800 hover:underline">
            <AlertTriangle className="size-4" />
            Map unknown SKUs on Inventory › SKU mapping
          </Link>
        )}
      </div>

      <div className="bg-card overflow-hidden rounded-xl border shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-muted-foreground text-left text-xs font-semibold tracking-wide uppercase">
              <tr>
                <th className="w-8 px-2 py-3" />
                <th className="px-3 py-3">Order</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Items</th>
                <th className="px-3 py-3 text-right">Sales</th>
                <th className="px-3 py-3 text-right">Cost</th>
                <th className="px-3 py-3 text-right">Fees</th>
                <th className="px-3 py-3 text-right">Profit</th>
                <th className="px-3 py-3 text-right">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {!data && isLoading && (
                <tr>
                  <td colSpan={9} className="py-12 text-center">
                    <Loader2 className="text-muted-foreground mx-auto size-5 animate-spin" />
                  </td>
                </tr>
              )}
              {data?.orders.length === 0 && (
                <tr>
                  <td colSpan={9} className="text-muted-foreground px-4 py-12 text-center">
                    {!anyFilter ? "No marketplace orders yet. They appear here once your pump sends them." : "No orders match."}
                  </td>
                </tr>
              )}
              {data?.orders.map((o) => (
                <OrderRows key={o.id} o={o} isOpen={open.has(o.id)} onToggle={() => toggle(o.id)} />
              ))}
            </tbody>
          </table>
        </div>
        {data && data.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm">
            <span className="text-muted-foreground">
              {formatNumber((data.page - 1) * data.pageSize + 1)}–{formatNumber(Math.min(data.page * data.pageSize, data.total))} of {formatNumber(data.total)}
            </span>
            <div className="flex items-center gap-2">
              <Select
                value={String(pageSize)}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 w-28 bg-white"
                aria-label="Rows per page"
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n} per page
                  </option>
                ))}
              </Select>
              <Button variant="outline" size="icon" disabled={page <= 1 || isLoading} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
                <ChevronLeft />
              </Button>
              <span className="tabular-nums">
                {page} / {pages}
              </span>
              <Button variant="outline" size="icon" disabled={page >= pages || isLoading} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </div>

      {reportOpen && (
        <FeeReportDialog
          onClose={() => setReportOpen(false)}
          onApplied={(message) => {
            setReportOpen(false);
            setNotice(message);
            load();
          }}
        />
      )}
      {sheetFile && (
        <FeeSheetDialog
          file={sheetFile}
          onClose={() => setSheetFile(null)}
          onApplied={(message) => {
            setSheetFile(null);
            setNotice(message);
            load();
          }}
        />
      )}
    </>
  );
}

function Notice({ tone, children }) {
  return (
    <div className={cn("mb-4 flex gap-2 rounded-lg border px-4 py-3 text-sm", tone === "amber" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-primary/30 bg-accent/40")}>
      <Info className="mt-0.5 size-4 shrink-0" />
      <p>{children}</p>
    </div>
  );
}

function OrderRows({ o, isOpen, onToggle }) {
  const unpaid = o.status === "unpaid";
  const muted = <span className="text-muted-foreground">—</span>;
  return (
    <Fragment>
      <tr className={cn("hover:bg-muted/30 cursor-pointer", o.reversed && "text-muted-foreground")} onClick={onToggle} data-order={o.orderNo}>
        <td className="px-2 py-2.5">
          <ChevronDown className={cn("text-muted-foreground size-4 transition-transform", !isOpen && "-rotate-90")} />
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          <span className="font-mono text-xs">{o.orderNo}</span>
          <span className="text-muted-foreground block text-xs">
            {PLATFORMS[o.platform]} · {dateTime(o.orderedAt)}
          </span>
        </td>
        <td className="px-3 py-2.5">
          <StatusPill status={o.status} />
          {o.reversed && <span className="text-muted-foreground mt-0.5 block text-[11px]">all reversed</span>}
          {o.platformStatus && o.platformStatus.toLowerCase().replace(/[\s-]+/g, "_") !== o.status && (
            <span className="text-muted-foreground mt-0.5 block font-mono text-[10px]" title="The status as the platform sent it">
              {o.platformStatus}
              {/^in[\s_-]?cancel$/i.test(o.platformStatus) && " · cancel requested"}
            </span>
          )}
        </td>
        <td className="max-w-72 px-3 py-2.5">
          <span className="line-clamp-2 text-xs">{o.items.map((i) => `${formatNumber(i.qty)}× ${i.sku}`).join(", ")}</span>
          {o.unmatched.length > 0 && <span className="mt-0.5 block text-[11px] font-medium text-amber-800">Unknown SKU: {o.unmatched.join(", ")}</span>}
        </td>
        <td className="px-3 py-2.5 text-right tabular-nums">{unpaid ? muted : formatRM(o.revenue)}</td>
        <td className="px-3 py-2.5 text-right tabular-nums">
          {unpaid || o.cost == null ? (
            <span className="text-muted-foreground text-xs" title={o.costNote ?? undefined}>
              {unpaid ? "—" : "not costed"}
            </span>
          ) : (
            <>
              {formatRM(o.cost)}
              {o.costNote && <span className="block text-[11px] text-amber-700">{o.costNote}</span>}
            </>
          )}
        </td>
        <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
          {o.fees.source === "none" ? (
            muted
          ) : (
            <>
              {formatRM(o.fees.total)} <FeeSourceTag source={o.fees.source} final={o.fees.final} />
            </>
          )}
        </td>
        <td className={cn("px-3 py-2.5 text-right font-semibold tabular-nums", o.profit < 0 && "text-red-700")}>{o.profit == null ? muted : signedRM(o.profit)}</td>
        <td className="px-3 py-2.5 text-right text-xs whitespace-nowrap tabular-nums">
          {o.margin == null ? (
            muted
          ) : (
            <span title={o.marginBeforeFees != null ? `${o.marginBeforeFees}% before fees` : undefined}>
              {o.margin}%{o.marginBeforeFees != null && <span className="text-muted-foreground block">{o.marginBeforeFees}% before fees</span>}
            </span>
          )}
        </td>
      </tr>
      {isOpen && (
        <tr className="bg-muted/20">
          <td />
          <td colSpan={8} className="px-3 py-3">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <div>
                <p className="text-muted-foreground mb-1 text-xs font-semibold uppercase">Items</p>
                <ul className="divide-y rounded-md border bg-white text-xs">
                  {o.items.map((i, n) => (
                    <li key={n} className="flex justify-between gap-3 px-3 py-1.5">
                      <span className="min-w-0">
                        <span className="font-mono">{i.sku}</span>
                        <span className="text-muted-foreground block truncate">
                          {i.noStock ? "No stock (service or package)" : (i.product ?? "Unknown SKU: map it on Inventory › SKU mapping")}
                          {i.packQty > 1 && ` · pack of ${i.packQty}`}
                        </span>
                      </span>
                      <span className="tabular-nums whitespace-nowrap">
                        {formatNumber(i.qty)} × {i.unitPrice == null ? "—" : formatRM(i.unitPrice)}
                      </span>
                    </li>
                  ))}
                </ul>
                {o.buyerName && <p className="text-muted-foreground mt-2 text-xs">Buyer: {o.buyerName}</p>}
                {o.total != null && o.revenue > 0 && Math.abs(o.total - o.revenue) >= 0.01 && (
                  <p className="text-muted-foreground mt-1 text-xs" title="Sales use the items' selling prices; vouchers you fund are a fee, platform-funded ones aren't your cost">
                    Buyer paid {formatRM(o.total)} (items {formatRM(o.revenue)}; the difference is vouchers or shipping)
                  </p>
                )}
              </div>
              <div>
                <p className="text-muted-foreground mb-1 flex items-center gap-2 text-xs font-semibold uppercase">
                  Fees <FeeSourceTag source={o.fees.source} final={o.fees.final} />
                </p>
                {o.fees.source === "none" ? (
                  <p className="text-muted-foreground text-xs">None: {o.reversed ? "the order was reversed and no fees were sent" : "not sold yet"}.</p>
                ) : (
                  <ul className="rounded-md border bg-white text-xs">
                    {Object.entries(o.fees.parts)
                      .filter(([, v]) => v !== 0)
                      .map(([k, v]) => (
                        <li key={k} className="flex justify-between px-3 py-1">
                          <span>{k === "other" && o.fees.source === "estimate" ? "Fixed fee per order" : FEE_LABELS[k]}</span>
                          <span className="tabular-nums">{signedRM(v)}</span>
                        </li>
                      ))}
                    <li className="flex justify-between border-t px-3 py-1 font-semibold">
                      <span>Total</span>
                      <span className="tabular-nums">{formatRM(o.fees.total)}</span>
                    </li>
                  </ul>
                )}
                {o.fees.ratesMissing && <p className="mt-1 text-xs text-amber-800">No commission or fee rates set for {PLATFORMS[o.platform]} yet: only the fixed fee per order is counted.</p>}
                {o.payout != null && (
                  <p className="text-muted-foreground mt-2 text-xs">
                    Payout {signedRM(o.payout)}
                    {o.paidOutAt && ` on ${new Date(o.paidOutAt).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" })}`}
                  </p>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

const pct = (n) => (n == null ? "default" : `${n}%`);

function FeeSheetDialog({ file, onClose, onApplied }) {
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    importFeeSheet(file, false)
      .then(setPlan)
      .catch((err) => setError(err.message))
      .finally(() => setBusy(false));
  }, [file]);

  async function onApply() {
    setBusy(true);
    setError("");
    try {
      const result = await importFeeSheet(file, true);
      if (!result.applied) {
        setPlan(result);
        setBusy(false);
        return;
      }
      onApplied(`Saved ${plural(result.changes.length, "fee rate change")} from ${file.name}. Estimated fees use them straight away.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const changes = plan?.changes ?? [];
  return (
    <Modal
      open
      onClose={onClose}
      title="Upload fee rates"
      className="sm:max-w-2xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onApply} disabled={busy || !plan || plan.errorCount > 0 || changes.length === 0}>
            {busy && plan && <Loader2 className="animate-spin" />}
            Save {plural(changes.length, "change")}
          </Button>
        </>
      }
    >
      <p className="text-muted-foreground mb-3 text-sm">{file.name}</p>
      {busy && !plan && (
        <p className="flex items-center gap-2 text-sm">
          <Loader2 className="size-4 animate-spin" />
          Reading the sheet…
        </p>
      )}
      {error && <p className="text-destructive rounded-md bg-red-50 px-3 py-2 text-sm">{error}</p>}
      {plan && (
        <div className="flex flex-col gap-4 text-sm">
          {plan.errorCount > 0 && (
            <div className="rounded-md bg-red-50 px-3 py-2 text-red-800">
              <p className="font-semibold">Fix {plural(plan.errorCount, "problem")} in the sheet and upload it again. Nothing has been saved.</p>
              <ul className="mt-1 list-disc pl-5">
                {plan.errors.map((e, i) => (
                  <li key={i}>
                    Row {e.row}
                    {e.sku ? ` (${e.sku})` : ""}: {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {plan.errorCount === 0 && changes.length === 0 && <p>No changes: the sheet matches the rates already saved.</p>}
          {changes.length > 0 && (
            <>
              <p>Each product's own commission rate. A blank cell goes back to the platform default in Settings.</p>
              <div className="max-h-80 overflow-auto rounded-md border">
                <table className="w-full">
                  <thead className="bg-muted/60 text-muted-foreground sticky top-0 text-left text-xs font-semibold uppercase">
                    <tr>
                      <th className="px-3 py-2">Item</th>
                      <th className="px-3 py-2">Platform</th>
                      <th className="px-3 py-2 text-right">Commission</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {changes.map((c) => (
                      <tr key={`${c.variantId}-${c.platform}`}>
                        <td className="px-3 py-1.5">
                          <span className="font-mono text-xs">{c.sku}</span>
                          <span className="text-muted-foreground block truncate text-xs">{c.name}</span>
                        </td>
                        <td className="px-3 py-1.5">{PLATFORMS[c.platform]}</td>
                        <td className="px-3 py-1.5 text-right whitespace-nowrap tabular-nums">
                          {pct(c.from)} → {pct(c.to)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
