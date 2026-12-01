import { Download, FileSpreadsheet, History, Info, Loader2, RotateCcw, Search, Tag, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/Pagination";
import { cn } from "@/lib/utils";
import { FormField, Select } from "../components/FormField";
import { Modal } from "../components/Modal";
import { PageHeader } from "../components/PageHeader";
import { formatDate, formatNumber, formatRM } from "../format";
import { downloadOpeningSheet, getItemCosting, importOpeningSheet, listCostingItems } from "../services/costingService";

const EXTRA_FIELDS = [
  { key: "labor", label: "Labor" },
  { key: "shipping", label: "Shipping / freight" },
  { key: "duties", label: "Duties & taxes" },
  { key: "overhead", label: "Overhead" },
];

const INITIAL = { quantity: "100", goods: "", labor: "", shipping: "", duties: "", overhead: "", margin: "40" };

const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

const rm4 = (n) => (n == null ? "—" : n < 1 ? `RM ${n.toFixed(4).replace(/0{1,2}$/, "")}` : formatRM(n));

function itemLabel(i) {
  return `${i.productName}${i.variantName ? ` — ${i.variantName}` : ""}`;
}

export function CostingPage() {
  const [items, setItems] = useState([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [purchasedOnly, setPurchasedOnly] = useState(false);
  const [variantId, setVariantId] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const historyPaging = usePagination(detail?.history ?? [], { defaultPageSize: 10 });
  const [error, setError] = useState("");
  const [form, setForm] = useState(INITIAL);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const [startedAt, setStartedAt] = useState(null);
  const [reload, setReload] = useState(0);
  const [sheetFile, setSheetFile] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState("");
  const sheetInput = useRef(null);
  const ledgerPaging = usePagination(detail?.ledger ?? [], { defaultPageSize: 10 });

  useEffect(() => {
    listCostingItems()
      .then((d) => {
        setItems(d.items);
        setStartedAt(d.startedAt);
      })
      .catch((err) => setError(err.message))
      .finally(() => setItemsLoading(false));
  }, [reload]);

  async function onDownloadSheet() {
    setDownloading(true);
    setError("");
    try {
      await downloadOpeningSheet();
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  }

  useEffect(() => {
    if (!variantId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setError("");
    getItemCosting(variantId)
      .then((d) => {
        if (cancelled) return;
        setDetail(d);
        const start = d.costing.avgCost ?? d.summary.avgUnitCost ?? d.summary.lastUnitCost;
        setForm((f) => ({ ...f, goods: start == null ? "" : String(start) }));
      })
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setDetailLoading(false));
    return () => {
      cancelled = true;
    };
  }, [variantId, reload]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) => (!purchasedOnly || i.receivedQty > 0) && (!q || itemLabel(i).toLowerCase().includes(q) || i.sku.toLowerCase().includes(q) || String(i.variantId) === variantId),
    );
  }, [items, search, purchasedOnly, variantId]);

  const purchasedCount = items.filter((i) => i.receivedQty > 0).length;

  const quantity = Math.floor(toNum(form.quantity));
  const goods = toNum(form.goods);
  const extras = EXTRA_FIELDS.reduce((s, f) => s + toNum(form[f.key]), 0);
  const margin = toNum(form.margin);
  const marginValid = margin < 100;
  const unitCost = quantity > 0 ? goods + extras / quantity : goods;
  const sellingPrice = marginValid ? unitCost / (1 - margin / 100) : 0;
  const profitPerUnit = sellingPrice - unitCost;
  const markup = unitCost > 0 ? (profitPerUnit / unitCost) * 100 : 0;

  const shopPrice = detail ? (detail.variant.specialPrice ?? detail.variant.price) : null;
  const shopMargin = shopPrice ? ((shopPrice - unitCost) / shopPrice) * 100 : null;

  const s = detail?.summary;

  return (
    <>
      <PageHeader
        title="Costing Calculation"
        description="Each item's moving average cost, from the opening cost sheet and received purchases. Pick an item to see its cost history and work out a selling price."
        actions={
          <>
            <Button variant="outline" onClick={onDownloadSheet} disabled={downloading}>
              {downloading ? <Loader2 className="animate-spin" /> : <Download />}
              Cost sheet
            </Button>
            <Button variant="outline" onClick={() => sheetInput.current.click()}>
              <FileSpreadsheet />
              Upload cost sheet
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
            <Button
              variant="outline"
              onClick={() => {
                setForm(INITIAL);
                setVariantId("");
                setSearch("");
              }}
            >
              <RotateCcw />
              Reset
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
      {!itemsLoading && !startedAt && (
        <div className="border-primary/30 bg-accent/40 mb-6 flex gap-3 rounded-lg border px-4 py-3 text-sm">
          <Info className="text-primary mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-semibold">Costing hasn't started yet</p>
            <p className="text-muted-foreground mt-0.5">
              Download the cost sheet, fill in each item's unit cost (copy them from your Google Sheet) and check the quantities, then upload it. From then on every
              purchase updates the average and every sale, on any channel, is costed. Sales before the upload aren't costed. Website stock is never changed here.
            </p>
          </div>
        </div>
      )}
      {sheetFile && (
        <CostSheetDialog
          file={sheetFile}
          onClose={() => setSheetFile(null)}
          onApplied={(message) => {
            setSheetFile(null);
            setNotice(message);
            setReload((n) => n + 1);
          }}
        />
      )}

      <Card className="mb-6">
        <CardContent className="p-5">
          <h2 className="mb-3 font-semibold">Item</h2>
          <div className="grid gap-3 lg:grid-cols-[18rem_1fr_auto] lg:items-center">
            <div className="relative">
              <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
              <Input placeholder="Search product or SKU" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
            </div>
            <div className="flex gap-2">
              <Select value={variantId} onChange={(e) => setVariantId(e.target.value)} disabled={itemsLoading} aria-label="Item">
                <option value="">{itemsLoading ? "Loading items…" : `No item (enter costs manually) · ${filteredItems.length} match`}</option>
                {filteredItems.map((i) => (
                  <option key={i.variantId} value={i.variantId}>
                    {itemLabel(i)} · {i.sku}
                    {i.movingAvg != null ? ` · avg ${rm4(i.movingAvg)}` : i.digital ? " · digital, no cost" : ""}
                  </option>
                ))}
              </Select>
              {variantId && (
                <Button variant="ghost" size="icon" onClick={() => setVariantId("")} aria-label="Clear item">
                  <X />
                </Button>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm whitespace-nowrap">
              <input type="checkbox" checked={purchasedOnly} onChange={(e) => setPurchasedOnly(e.target.checked)} className="accent-primary size-4" />
              Only items with purchases ({purchasedCount})
            </label>
          </div>
        </CardContent>
      </Card>

      {detailLoading && (
        <div className="mb-6 flex justify-center py-8">
          <Loader2 className="text-muted-foreground size-6 animate-spin" />
        </div>
      )}

      {detail && !detailLoading && detail.costing.startedAt && <CostLedgerCard detail={detail} paging={ledgerPaging} />}

      {detail && !detailLoading && (
        <Card className="mb-6">
          <CardContent className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 font-semibold">
                  <History className="text-muted-foreground size-4" />
                  Purchase history
                </h2>
                <p className="text-muted-foreground mt-0.5 truncate text-sm">
                  {itemLabel(detail.variant)} · SKU {detail.variant.sku}
                </p>
              </div>
              <Link to={`/system/products/${detail.variant.productId}`} className="text-primary text-sm font-medium hover:underline">
                Shop price {shopPrice == null ? "not set" : formatRM(shopPrice)} · edit
              </Link>
            </div>

            {s.receivedQty === 0 ? (
              <p className="bg-muted/50 text-muted-foreground mt-4 rounded-lg px-4 py-3 text-sm">
                No goods received for this item yet{s.onOrderQty ? ` (${formatNumber(s.onOrderQty)} paid, on the way)` : ""}. Enter the goods cost below, or{" "}
                <Link to="/system/purchasing" className="text-primary font-medium hover:underline">
                  record a purchase
                </Link>{" "}
                and receive it.
              </p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Metric label="Average landed cost" value={rm4(s.avgUnitCost)} hint={`All ${formatNumber(s.receivedQty)} pcs ever received · ${s.poCount} purchase${s.poCount === 1 ? "" : "s"}`} highlight />
                <Metric label="Last landed cost" value={rm4(s.lastUnitCost)} hint={`${s.lastSupplier} · ${formatDate(s.lastDate)}`} />
                <Metric label="Lowest / highest" value={`${rm4(s.minUnitCost)} / ${rm4(s.maxUnitCost)}`} hint="Landed, per piece" />
                <Metric label="Total landed" value={formatRM(s.totalSpend)} hint={s.onOrderQty ? `${formatNumber(s.onOrderQty)} more pcs paid, on the way` : "Goods received"} />
              </div>
            )}

            {detail.history.length > 0 && (
              <div className="mt-4 overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-muted-foreground text-left text-xs font-semibold tracking-wide uppercase">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Purchase</th>
                      <th className="px-3 py-2">Supplier</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Unit cost</th>
                      <th className="px-3 py-2 text-right">Line total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {historyPaging.pageRows.map((h, i) => (
                      <tr key={`${h.poId}-${i}`} className={cn(h.status !== "received" && "text-muted-foreground")}>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(h.orderDate)}</td>
                        <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{h.poNumber}</td>
                        <td className="px-3 py-2">{h.supplier}</td>
                        <td className="px-3 py-2">
                          <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", h.status === "received" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700")}>
                            {h.status === "received" ? "Received" : "Paid, on the way (not averaged)"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(h.qty)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{rm4(h.unitCost)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatRM(h.qty * h.unitCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pagination {...historyPaging} className="border-t px-3 py-2.5" />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardContent className="p-5">
            <h2 className="mb-4 font-semibold">Costs</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Goods cost per piece (RM)" htmlFor="goods" className="sm:col-span-2">
                <Input id="goods" type="number" min="0" step="0.0001" inputMode="decimal" placeholder="0.00" value={form.goods} onChange={set("goods")} />
                {s && (detail.costing.avgCost != null || s.avgUnitCost != null || s.lastUnitCost != null) && (
                  <div className="mt-1 flex flex-wrap gap-2">
                    {detail.costing.avgCost != null && (
                      <QuickFill active={toNum(form.goods) === detail.costing.avgCost} onClick={() => setForm((f) => ({ ...f, goods: String(detail.costing.avgCost) }))}>
                        Use cost now {rm4(detail.costing.avgCost)}
                      </QuickFill>
                    )}
                    {s.avgUnitCost != null && (
                      <QuickFill active={toNum(form.goods) === s.avgUnitCost} onClick={() => setForm((f) => ({ ...f, goods: String(s.avgUnitCost) }))}>
                        Use purchase average {rm4(s.avgUnitCost)}
                      </QuickFill>
                    )}
                    {s.lastUnitCost != null && (
                      <QuickFill active={toNum(form.goods) === s.lastUnitCost} onClick={() => setForm((f) => ({ ...f, goods: String(s.lastUnitCost) }))}>
                        Use last {rm4(s.lastUnitCost)}
                      </QuickFill>
                    )}
                  </div>
                )}
              </FormField>
              <FormField label="Quantity (pieces in this batch)" htmlFor="quantity" error={quantity > 0 ? undefined : "Enter at least 1"} className="sm:col-span-2">
                <Input id="quantity" type="number" min="1" step="1" value={form.quantity} onChange={set("quantity")} />
              </FormField>
              <p className="text-muted-foreground -mb-1 text-xs sm:col-span-2">Other costs for the whole batch (RM). They're spread across the quantity above.</p>
              {EXTRA_FIELDS.map((f) => (
                <FormField key={f.key} label={f.label} htmlFor={f.key}>
                  <Input id={f.key} type="number" min="0" step="0.01" inputMode="decimal" placeholder="0.00" value={form[f.key]} onChange={set(f.key)} />
                </FormField>
              ))}
            </div>
            <div className="mt-6 border-t pt-5">
              <FormField label="Target margin (%)" htmlFor="margin" error={marginValid ? undefined : "Margin must be below 100%"} className="sm:max-w-xs">
                <Input id="margin" type="number" min="0" max="99.9" step="0.1" value={form.margin} onChange={set("margin")} />
              </FormField>
              <p className="text-muted-foreground mt-2 text-xs">Margin is profit as a share of the selling price: price = unit cost ÷ (1 − margin).</p>
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card>
            <CardContent className="p-5">
              <p className="text-muted-foreground text-sm font-medium">Landed unit cost</p>
              <p className="mt-1 text-3xl font-bold tabular-nums">{rm4(unitCost)}</p>
              <p className="text-muted-foreground mt-1 text-xs">
                {rm4(goods)} goods + {formatRM(extras)} ÷ {formatNumber(quantity || 0)} pcs
              </p>
            </CardContent>
          </Card>
          <Card className="border-primary/30 bg-accent/40">
            <CardContent className="p-5">
              <p className="text-muted-foreground text-sm font-medium">Suggested selling price</p>
              <p className="text-primary mt-1 text-3xl font-bold tabular-nums">{rm4(sellingPrice)}</p>
              <p className="text-muted-foreground mt-1 text-xs">per piece at {margin}% margin</p>
            </CardContent>
          </Card>
          {detail && shopPrice != null && (
            <Card>
              <CardContent className="flex items-start gap-3 p-5">
                <Tag className="text-muted-foreground mt-0.5 size-5 shrink-0" />
                <div>
                  <p className="text-muted-foreground text-sm font-medium">At your current shop price {formatRM(shopPrice)}</p>
                  <p className={cn("mt-1 text-xl font-bold tabular-nums", shopMargin < 0 ? "text-red-700" : shopMargin < margin ? "text-amber-700" : "text-emerald-700")}>
                    {shopMargin.toFixed(1)}% margin
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    {formatRM(shopPrice - unitCost)} profit per piece
                    {shopMargin < margin && shopMargin >= 0 ? " · below your target" : ""}
                    {shopMargin < 0 ? " · selling at a loss" : ""}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardContent className="grid grid-cols-2 gap-4 p-5 text-sm">
              <div>
                <p className="text-muted-foreground">Profit / piece</p>
                <p className="mt-1 font-semibold tabular-nums">{rm4(profitPerUnit)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Markup on cost</p>
                <p className="mt-1 font-semibold tabular-nums">{markup.toFixed(1)}%</p>
              </div>
              <div>
                <p className="text-muted-foreground">Batch revenue</p>
                <p className="mt-1 font-semibold tabular-nums">{formatRM(sellingPrice * quantity)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Batch profit</p>
                <p className="mt-1 font-semibold tabular-nums">{formatRM(profitPerUnit * quantity)}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function Metric({ label, value, hint, highlight }) {
  return (
    <div className={cn("rounded-lg border p-3", highlight && "border-primary/30 bg-accent/40")}>
      <p className="text-muted-foreground text-xs font-medium">{label}</p>
      <p className={cn("mt-1 text-lg font-bold tabular-nums", highlight && "text-primary")}>{value}</p>
      <p className="text-muted-foreground truncate text-xs" title={hint}>
        {hint}
      </p>
    </div>
  );
}

function QuickFill({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
    >
      {children}
    </button>
  );
}

const SOURCE_LABELS = {
  opening: "Opening cost",
  adjustment: "Cost sheet",
  purchase: "Purchase",
  website: "Website order",
  marketplace: "Marketplace order",
  b2b: "Delivery order",
};

function CostLedgerCard({ detail, paging }) {
  const c = detail.costing;
  const missing = detail.ledger.filter((m) => m.qty < 0 && m.unitCost == null).length;
  return (
    <Card className="mb-6">
      <CardContent className="p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <History className="text-muted-foreground size-4" />
          Cost now
        </h2>
        <p className="text-muted-foreground mt-0.5 text-sm">Counted only to value stock and cost each sale. It isn't the website's stock, which comes from BigSeller.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Metric label="Average cost per piece" value={c.avgCost == null ? "No cost yet" : rm4(c.avgCost)} hint="Moving average: what the next sale costs" highlight />
          <Metric label="Pieces counted" value={formatNumber(c.qty)} hint={c.qty < 0 ? "Below zero: sales recorded before a purchase" : "Opening sheet + purchases − sales"} />
          <Metric label="Stock value" value={c.value == null ? "—" : formatRM(c.value)} hint="Pieces × average cost" />
        </div>
        {missing > 0 && (
          <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {missing} sale{missing === 1 ? "" : "s"} below had no cost because the item had none yet. Add its cost to the cost sheet; later sales use it.
          </p>
        )}
        {detail.ledger.length === 0 ? (
          <p className="bg-muted/50 text-muted-foreground mt-4 rounded-lg px-4 py-3 text-sm">Nothing recorded for this item since costing started.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-muted-foreground text-left text-xs font-semibold tracking-wide uppercase">
                <tr>
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">What</th>
                  <th className="px-3 py-2 text-right">Pieces</th>
                  <th className="px-3 py-2 text-right">Cost / pc</th>
                  <th className="px-3 py-2 text-right">Value</th>
                  <th className="px-3 py-2 text-right">Left</th>
                  <th className="px-3 py-2 text-right">Average after</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {paging.pageRows.map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2 whitespace-nowrap">{new Date(m.at).toLocaleString("en-MY", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                    <td className="px-3 py-2">
                      {SOURCE_LABELS[m.source] ?? m.source}
                      {m.ref && <span className="text-muted-foreground ml-1 font-mono text-xs">{m.ref}</span>}
                      {m.note && m.note !== m.ref && <span className="text-muted-foreground block text-xs">{m.note}</span>}
                    </td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", m.qty < 0 ? "text-red-700" : "text-emerald-700")}>
                      {m.qty > 0 ? "+" : ""}
                      {formatNumber(m.qty)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{m.unitCost == null ? <span className="text-amber-700">no cost</span> : rm4(m.unitCost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{m.unitCost == null ? "—" : formatRM(Math.abs(m.qty) * m.unitCost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatNumber(m.qtyAfter)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{rm4(m.avgAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination {...paging} className="border-t px-3 py-2.5" />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const plural = (n, word) => `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;
const cost4 = (n) => (n == null ? "none" : rm4(n));

function CostSheetDialog({ file, onClose, onApplied }) {
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    importOpeningSheet(file, false)
      .then(setPlan)
      .catch((err) => setError(err.message))
      .finally(() => setBusy(false));
  }, [file]);

  async function onApply() {
    setBusy(true);
    setError("");
    try {
      const result = await importOpeningSheet(file, true);
      if (!result.applied) {
        setPlan(result);
        setBusy(false);
        return;
      }
      onApplied(
        `Saved costs for ${plural(result.changes.length, "item")} from ${file.name}.${plan.startedAt ? "" : " Costing has started: purchases and sales from now on are costed."}`,
      );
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
      title={plan && !plan.startedAt ? "Upload opening costs" : "Upload cost sheet"}
      className="sm:max-w-3xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onApply} disabled={busy || !plan || plan.errorCount > 0 || changes.length === 0}>
            {busy && plan && <Loader2 className="animate-spin" />}
            {plan && !plan.startedAt ? `Start costing with ${plural(changes.length, "item")}` : `Save ${plural(changes.length, "change")}`}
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
          {!plan.startedAt && plan.errorCount === 0 && (
            <p>
              Saving sets each item's quantity and average cost, and starts costing. Sales from before now aren't costed: their pieces are already out of the quantities
              here. Saving again later corrects costs and quantities.
            </p>
          )}
          {plan.startedAt && plan.errorCount === 0 && changes.length > 0 && (
            <p>Saving replaces these items' quantity and average cost. Past sales keep the cost they had.</p>
          )}
          {plan.errorCount === 0 && changes.length === 0 && <p>No changes: the sheet matches what is already saved.</p>}
          {(plan.missingCost.length > 0 || plan.notInSheet.length > 0) && (
            <div className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">
              <p className="font-semibold">
                {plural(plan.missingCost.length + plan.notInSheet.length, "item")} still {plan.missingCost.length + plan.notInSheet.length === 1 ? "has" : "have"} no cost
              </p>
              <p className="mt-0.5">Their sales are marked "no cost" until you add one, in another upload or by receiving a purchase.</p>
              <p className="mt-1 text-xs">
                {[...plan.missingCost, ...plan.notInSheet]
                  .slice(0, 12)
                  .map((m) => m.sku)
                  .join(", ")}
                {plan.missingCost.length + plan.notInSheet.length > 12 ? ", …" : ""}
              </p>
            </div>
          )}
          {changes.length > 0 && (
            <div className="max-h-80 overflow-auto rounded-md border">
              <table className="w-full">
                <thead className="bg-muted/60 text-muted-foreground sticky top-0 text-left text-xs font-semibold uppercase">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2 text-right">Pieces</th>
                    <th className="px-3 py-2 text-right">Unit cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {changes.map((c) => (
                    <tr key={c.variantId}>
                      <td className="px-3 py-1.5">
                        <span className="font-mono text-xs">{c.sku}</span>
                        <span className="text-muted-foreground block truncate text-xs">{c.name}</span>
                      </td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap tabular-nums">
                        {c.qtyFrom === c.qtyTo ? formatNumber(c.qtyTo) : `${formatNumber(c.qtyFrom)} → ${formatNumber(c.qtyTo)}`}
                        {c.bigseller != null && c.bigseller !== c.qtyTo && <span className="text-muted-foreground block text-xs">BigSeller {formatNumber(c.bigseller)}</span>}
                      </td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap tabular-nums">{c.costFrom === c.costTo ? cost4(c.costTo) : `${cost4(c.costFrom)} → ${cost4(c.costTo)}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
