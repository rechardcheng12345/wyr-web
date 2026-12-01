import { Ban, Eye, PackageCheck, Pencil, Plus, Trash2, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { DataTable } from "../components/DataTable";
import { FormField, Select } from "../components/FormField";
import { Modal } from "../components/Modal";
import { PageHeader } from "../components/PageHeader";
import { formatDate, formatNumber, formatRM, localISODate } from "../format";
import { listStock } from "../services/inventoryService";
import { cancelPurchaseOrder, deletePurchaseOrder, getFxRate, listPurchaseOrders, receiveGoods, savePurchaseOrder, undoReceipt } from "../services/purchasingService";

// Purchases are recorded when paid (no PO step). Goods then arrive in one or more receipts, each with
// its own freight and other costs, which set the pieces' landed cost for costing. See
// server/src/routes/admin-purchasing.js. Website stock is never changed here: it comes from BigSeller.

const STATUS = {
  paid: { label: "Paid · on the way", className: "bg-blue-50 text-blue-700" },
  partly_received: { label: "Partly received", className: "bg-amber-50 text-amber-800" },
  received: { label: "Received", className: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: "Cancelled", className: "bg-red-50 text-red-700" },
};

// Where it was bought, and the currency each charges in (the form's default; the user can change it).
const SOURCES = [
  { value: "taobao", label: "Taobao", currency: "MYR" },
  { value: "1688", label: "1688", currency: "CNY" },
  { value: "other", label: "Other" },
];
// RMB is what the purchaser calls it; CNY is the code saved.
const curLabel = (c) => (c === "CNY" ? "RMB" : c);
const RATE_STATUS = {
  live: "today's fetch",
  cached: "fetched earlier today",
  stale: "the last rate fetched; today's couldn't be reached",
  last_purchase: "your last purchase in this currency; no rate could be fetched",
};

const newKey = () => crypto.randomUUID();
const emptyLine = () => ({ key: newKey(), variantId: null, sku: "", description: "", qty: "1", unitPrice: "" });
const emptyCost = () => ({ key: newKey(), label: "", amount: "" });
const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round4 = (n) => Math.round(n * 10000) / 10000;
const rm4 = (n) => (n == null ? "—" : n < 1 ? `RM ${n.toFixed(4)}` : formatRM(n));
const money = (currency, n) => (currency === "MYR" ? formatRM(n) : `${curLabel(currency)} ${n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const plural = (n, word) => `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;

/** Same rule as the server (landedCosts): extra costs spread over the goods in a receipt by value. */
function landedCosts(lines, extras) {
  const value = lines.reduce((s, l) => s + l.qty * l.unitCost, 0);
  const pieces = lines.reduce((s, l) => s + l.qty, 0);
  return lines.map((l) => round4(value > 0 ? l.unitCost * (1 + extras / value) : l.unitCost + (pieces ? extras / pieces : 0)));
}

function StatusPill({ status }) {
  const s = STATUS[status] ?? { label: status, className: "bg-muted" };
  return <span className={`rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${s.className}`}>{s.label}</span>;
}

export function PurchasingPage() {
  const [data, setData] = useState({ orders: [], suppliers: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [editing, setEditing] = useState(null);
  const [receiving, setReceiving] = useState(null);
  const [viewingId, setViewingId] = useState(null);
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await listPurchaseOrders());
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const done = (message) => {
    setNotice(message);
    load();
  };

  const rows = statusFilter ? data.orders.filter((o) => o.status === statusFilter) : data.orders;
  const viewing = viewingId ? data.orders.find((o) => o.id === viewingId) : null;
  const open = (r) => r.status === "paid" || r.status === "partly_received";
  const untouched = (r) => r.receipts.length === 0;

  const columns = [
    { key: "poNumber", header: "Number", className: "font-mono text-xs whitespace-nowrap" },
    {
      key: "supplier",
      header: "Supplier",
      className: "min-w-40",
      render: (r) => (
        <>
          {r.supplier}
          {r.source && <span className="text-muted-foreground block text-xs">{SOURCES.find((s) => s.value === r.source)?.label ?? r.source}</span>}
        </>
      ),
    },
    { key: "orderDate", header: "Paid on", className: "whitespace-nowrap", render: (r) => formatDate(r.orderDate) },
    { key: "status", header: "Status", render: (r) => <StatusPill status={r.status} /> },
    {
      key: "items",
      header: "Items",
      className: "min-w-56",
      render: (r) => (
        <span className="text-muted-foreground line-clamp-2 text-xs">
          {r.lines.map((l) => `${formatNumber(l.qty)}× ${l.sku ?? l.description}`).join(", ")}
        </span>
      ),
    },
    {
      key: "received",
      header: "Arrived",
      align: "right",
      render: (r) => (
        <span className={cn("tabular-nums whitespace-nowrap", r.receivedQty < r.orderedQty && r.status !== "cancelled" && "text-amber-800")}>
          {formatNumber(r.receivedQty)} / {formatNumber(r.orderedQty)}
        </span>
      ),
    },
    {
      key: "total",
      header: "Paid",
      align: "right",
      render: (r) => (
        <div className="whitespace-nowrap">
          <span className="font-medium tabular-nums">{formatRM(r.total)}</span>
          {r.currency !== "MYR" && <span className="text-muted-foreground block text-xs tabular-nums">{money(r.currency, r.totalPaid)}</span>}
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (r) => (
        <div className="flex justify-end gap-1">
          {open(r) && (
            <Button size="sm" onClick={() => setReceiving(r)}>
              <PackageCheck />
              Receive
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={() => setViewingId(r.id)} aria-label="Details" title="Details and receipts">
            <Eye />
          </Button>
          {r.status === "paid" && untouched(r) && (
            <>
              <Button variant="ghost" size="icon" onClick={() => setEditing(r)} aria-label="Edit" title="Edit">
                <Pencil />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => setConfirm({ type: "cancel", po: r })} aria-label="Cancel purchase" title="Cancel (refunded)">
                <Ban />
              </Button>
            </>
          )}
          {untouched(r) && (
            <Button variant="ghost" size="icon" onClick={() => setConfirm({ type: "delete", po: r })} aria-label="Delete" title="Delete" className="text-red-600 hover:bg-red-50 hover:text-red-700">
              <Trash2 />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Purchasing"
        description="Record a purchase when you pay the supplier. When the goods arrive, receive them with their freight and other costs: that sets each piece's landed cost for costing. Website stock still comes from BigSeller."
        actions={
          <Button onClick={() => setEditing({})}>
            <Plus />
            Record purchase
          </Button>
        }
      />
      {notice && (
        <p role="status" className="mb-4 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {notice}
        </p>
      )}
      {error && <p className="text-destructive mb-4 rounded-md bg-red-50 px-3 py-2 text-sm">{error}</p>}
      <div className="mb-4">
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="bg-white sm:w-48" aria-label="Status">
          <option value="">All statuses</option>
          {Object.entries(STATUS).map(([k, s]) => (
            <option key={k} value={k}>
              {s.label}
            </option>
          ))}
        </Select>
      </div>
      <DataTable columns={columns} rows={rows} isLoading={isLoading} emptyMessage="No purchases yet. Record one when you pay a supplier." />

      {editing && (
        <PurchaseForm
          po={editing}
          suppliers={data.suppliers}
          onClose={() => setEditing(null)}
          onSaved={(po) => {
            setEditing(null);
            done(`${editing.id ? "Saved" : "Recorded"} ${po.poNumber}${po.status === "received" ? ", received in full" : ""}.`);
          }}
        />
      )}
      {receiving && (
        <ReceiveDialog
          po={receiving}
          onClose={() => setReceiving(null)}
          onDone={(po) => {
            setReceiving(null);
            done(`${po.poNumber}: goods received. ${po.status === "received" ? "Everything has arrived." : `${formatNumber(po.orderedQty - po.receivedQty)} pieces still to come.`}`);
          }}
        />
      )}
      {viewing && <DetailDialog po={viewing} onClose={() => setViewingId(null)} onChanged={done} />}
      {confirm && (
        <ConfirmDialog
          {...confirm}
          onClose={() => setConfirm(null)}
          onDone={(message) => {
            setConfirm(null);
            done(message);
          }}
        />
      )}
    </>
  );
}

const CONFIRM = {
  cancel: { title: "Cancel purchase?", body: "Use this when the supplier refunded you and nothing will arrive.", button: "Cancel purchase", run: cancelPurchaseOrder, done: (po) => `${po.poNumber} cancelled.` },
  delete: { title: "Delete purchase?", body: "It disappears from purchasing and costing.", button: "Delete", run: deletePurchaseOrder, done: (po) => `${po.poNumber} deleted.` },
};

function ConfirmDialog({ type, po, onClose, onDone }) {
  const cfg = CONFIRM[type];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function go() {
    setBusy(true);
    setError("");
    try {
      await cfg.run(po.id);
      onDone(cfg.done(po));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={cfg.title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Back
          </Button>
          <Button onClick={go} disabled={busy} className={type === "delete" ? "bg-red-600 hover:bg-red-700" : undefined}>
            {cfg.button}
          </Button>
        </>
      }
    >
      <p className="text-sm">
        <span className="font-mono font-semibold">{po.poNumber}</span> from {po.supplier}, {formatRM(po.total)}
      </p>
      <p className="text-muted-foreground mt-2 text-sm">{cfg.body}</p>
      {error && <p className="text-destructive mt-3 rounded-md bg-red-50 px-3 py-2 text-sm">{error}</p>}
    </Modal>
  );
}

/** Freight, duty and other costs of one delivery, in RM. */
function ExtraCosts({ costs, setCosts, errors, prefix }) {
  const update = (key, patch) => setCosts((cs) => cs.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Extra costs for this delivery (RM)</h3>
          <p className="text-muted-foreground text-xs">Freight, duty, bank and agent charges. Spread over the goods received by value.</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setCosts((cs) => [...cs, emptyCost()])}>
          <Plus />
          Add cost
        </Button>
      </div>
      {costs.length === 0 && <p className="text-muted-foreground rounded-md border border-dashed px-3 py-2 text-sm">No extra costs.</p>}
      <div className="flex flex-col gap-2">
        {costs.map((c, i) => (
          <div key={c.key} className="grid grid-cols-[minmax(0,1fr)_8rem_auto] items-start gap-2">
            <FormField label={i === 0 ? "What for" : undefined} error={errors[`${prefix}.${i}.label`]}>
              <Input value={c.label} placeholder="e.g. Sea freight" list="cost-labels" onChange={(e) => update(c.key, { label: e.target.value })} aria-label="What for" />
            </FormField>
            <FormField label={i === 0 ? "Amount" : undefined} error={errors[`${prefix}.${i}.amount`]}>
              <Input type="number" min="0" step="0.01" inputMode="decimal" value={c.amount} onChange={(e) => update(c.key, { amount: e.target.value })} aria-label="Amount in RM" />
            </FormField>
            <Button type="button" variant="ghost" size="icon" aria-label="Remove cost" onClick={() => setCosts((cs) => cs.filter((x) => x.key !== c.key))} className={i === 0 ? "mt-6" : "mt-1.5"}>
              <X />
            </Button>
          </div>
        ))}
      </div>
      <datalist id="cost-labels">
        {["Freight", "Sea freight", "Air freight", "Courier", "Import duty", "SST on import", "Bank charges", "Agent fee"].map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
    </div>
  );
}

/** Where the suggested rate came from, and a way back to it after typing another. */
function RateNote({ info, current, onUse }) {
  if (!info) return null;
  if (info.loading) return <span className="text-muted-foreground text-xs">Looking up the day's rate…</span>;
  if (info.rate == null)
    return <span className="text-xs text-amber-800">Couldn't get a rate for this day. Enter the rate you paid (RM for 1 unit).</span>;
  const day = info.rateDate ? formatDate(info.rateDate) : "";
  const differs = Math.abs(toNum(current) - info.rate) > 1e-9;
  return (
    <span className={cn("text-xs", info.status === "stale" || info.status === "last_purchase" ? "text-amber-800" : "text-muted-foreground")}>
      Rate {info.rate} for {day}
      {info.source ? ` from ${info.source}` : ""}
      {RATE_STATUS[info.status] && info.status !== "live" && info.status !== "cached" ? ` (${RATE_STATUS[info.status]})` : ""}. Change it to the rate you actually paid.
      {differs && (
        <button type="button" onClick={() => onUse(info.rate)} className="text-primary ml-1 font-medium hover:underline">
          Use {info.rate}
        </button>
      )}
    </span>
  );
}

const costsBody = (costs) => costs.map(({ label, amount }) => ({ label, amount: amount === "" ? "" : Number(amount) }));

function PurchaseForm({ po, suppliers, onClose, onSaved }) {
  const isNew = !po.id;
  const [supplier, setSupplier] = useState(po.supplier ?? "");
  const [orderDate, setOrderDate] = useState(po.orderDate ?? localISODate());
  const [source, setSource] = useState(po.source ?? "");
  const [currency, setCurrency] = useState(po.currency ?? "MYR");
  const [exchangeRate, setExchangeRate] = useState(po.exchangeRate && po.currency !== "MYR" ? String(po.exchangeRate) : "");
  // Once the user types a rate (or opens a saved purchase), the day's rate no longer overwrites it.
  const [rateTouched, setRateTouched] = useState(Boolean(po.id && po.currency !== "MYR"));
  const [rateInfo, setRateInfo] = useState(null);
  const [paymentRef, setPaymentRef] = useState(po.paymentRef ?? "");
  const [notes, setNotes] = useState(po.notes ?? "");
  const [lines, setLines] = useState(po.lines?.length ? po.lines.map((l) => ({ ...l, key: newKey(), qty: String(l.qty), unitPrice: String(l.unitPrice) })) : [emptyLine()]);
  const [arrived, setArrived] = useState(false);
  const [receivedOn, setReceivedOn] = useState(localISODate());
  const [costs, setCosts] = useState([]);
  const [stock, setStock] = useState([]);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listStock().then(setStock).catch(() => setStock([]));
  }, []);

  const groups = useMemo(() => {
    const map = new Map();
    for (const v of stock) map.set(v.productName, [...(map.get(v.productName) ?? []), v]);
    return [...map];
  }, [stock]);

  const updateLine = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function pickVariant(key, value) {
    if (!value) return updateLine(key, { variantId: null, sku: "" });
    const v = stock.find((s) => String(s.variantId) === value);
    updateLine(key, { variantId: v.variantId, sku: v.sku, description: [v.productName, v.variantName].filter(Boolean).join(" — ").slice(0, 255) });
  }

  const foreign = currency !== "MYR";
  const rate = foreign ? toNum(exchangeRate) : 1;

  // The rate for the day paid, from the server (cached per day; falls back when the source is down).
  useEffect(() => {
    if (!foreign || !/^[A-Z]{3}$/.test(currency) || !orderDate) {
      setRateInfo(null);
      return;
    }
    let cancelled = false;
    setRateInfo({ loading: true });
    getFxRate(currency, orderDate)
      .then((info) => {
        if (cancelled) return;
        setRateInfo(info);
        if (!rateTouched && info.rate != null) setExchangeRate(String(info.rate));
      })
      .catch(() => !cancelled && setRateInfo({ status: "none" }));
    return () => {
      cancelled = true;
    };
    // rateTouched is read, not watched: typing a rate mustn't refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foreign, currency, orderDate]);

  function pickSource(value) {
    setSource(value);
    const s = SOURCES.find((x) => x.value === value);
    if (s?.currency && s.currency !== currency) {
      setCurrency(s.currency);
      if (s.currency !== "MYR") setRateTouched(false);
    }
  }
  const totalPaid = lines.reduce((s, l) => s + toNum(l.qty) * toNum(l.unitPrice), 0);
  const extras = costs.reduce((s, c) => s + toNum(c.amount), 0);

  async function onSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError("");
    try {
      const saved = await savePurchaseOrder({
        id: po.id,
        supplier,
        orderDate,
        source,
        currency,
        exchangeRate: foreign ? (exchangeRate === "" ? null : Number(exchangeRate)) : 1,
        paymentRef,
        notes,
        lines: lines.map((l) => ({ variantId: l.variantId, sku: l.sku, description: l.description, qty: Number(l.qty), unitPrice: l.unitPrice === "" ? null : Number(l.unitPrice) })),
        receive: isNew && arrived ? { receivedOn, costs: costsBody(costs) } : undefined,
      });
      onSaved(saved);
    } catch (err) {
      setErrors(err.body?.fields ?? err.data?.fields ?? {});
      setFormError(err.message);
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? "Record purchase" : `Edit ${po.poNumber}`}
      className="max-w-4xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="purchase-form" disabled={saving}>
            {isNew ? (arrived ? "Record and receive" : "Record purchase") : "Save"}
          </Button>
        </>
      }
    >
      <form id="purchase-form" onSubmit={onSubmit} className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FormField label="Supplier" htmlFor="supplier" error={errors.supplier} className="lg:col-span-2">
            <Input id="supplier" list="supplier-list" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
            <datalist id="supplier-list">
              {suppliers.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </FormField>
          <FormField label="Paid on" htmlFor="orderDate" error={errors.orderDate}>
            <Input id="orderDate" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
          </FormField>
          <FormField label="Payment reference (optional)" htmlFor="paymentRef">
            <Input id="paymentRef" value={paymentRef} placeholder="e.g. 1688 order no." onChange={(e) => setPaymentRef(e.target.value)} />
          </FormField>
          <FormField label="Bought on" htmlFor="source" error={errors.source}>
            <Select id="source" value={source} onChange={(e) => pickSource(e.target.value)}>
              <option value="">Choose…</option>
              {SOURCES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                  {s.currency ? ` (pays in ${curLabel(s.currency)})` : ""}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Paid in" htmlFor="currency" error={errors.currency}>
            <Select
              id="currency"
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value);
                setRateTouched(false);
              }}
            >
              <option value="MYR">MYR (ringgit)</option>
              <option value="CNY">RMB (Chinese yuan)</option>
              {!["MYR", "CNY"].includes(currency) && <option value={currency}>{currency}</option>}
            </Select>
          </FormField>
          {foreign && (
            <FormField label={`Rate paid: RM for 1 ${curLabel(currency)}`} htmlFor="exchangeRate" error={errors.exchangeRate} className="lg:col-span-2">
              <Input
                id="exchangeRate"
                type="number"
                min="0"
                step="0.000001"
                inputMode="decimal"
                placeholder="e.g. 0.6200"
                value={exchangeRate}
                onChange={(e) => {
                  setExchangeRate(e.target.value);
                  setRateTouched(true);
                }}
              />
              <RateNote info={rateInfo} current={exchangeRate} onUse={(r) => setExchangeRate(String(r))} />
            </FormField>
          )}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Items</h3>
            <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
              <Plus />
              Add item
            </Button>
          </div>
          {errors.lines && <p className="text-destructive mb-2 text-sm">{errors.lines}</p>}
          <div className="flex flex-col gap-3">
            {lines.map((l, i) => {
              const err = (f) => errors[`lines.${i}.${f}`];
              const rmEach = toNum(l.unitPrice) * rate;
              return (
                <div key={l.key} className="grid grid-cols-2 items-start gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_5.5rem_7.5rem_auto] sm:border-0 sm:p-0">
                  <FormField label="Product" className="col-span-2 sm:col-span-1">
                    <Select value={l.variantId ?? ""} onChange={(e) => pickVariant(l.key, e.target.value)}>
                      <option value="">Custom item (not linked to a product)</option>
                      {groups.map(([name, variants]) => (
                        <optgroup key={name} label={name}>
                          {variants.map((v) => (
                            <option key={v.variantId} value={v.variantId}>
                              {v.variantName ? `${v.variantName} · ` : ""}
                              {v.sku}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </Select>
                  </FormField>
                  <FormField label="Description" error={err("description")} className="col-span-2 sm:col-span-1">
                    <Input value={l.description} onChange={(e) => updateLine(l.key, { description: e.target.value })} />
                  </FormField>
                  <FormField label="Qty" error={err("qty")}>
                    <Input type="number" min="1" step="1" value={l.qty} onChange={(e) => updateLine(l.key, { qty: e.target.value })} />
                  </FormField>
                  <FormField label={`Price each (${currency || "?"})`} error={err("unitPrice")}>
                    <Input type="number" min="0" step="0.0001" inputMode="decimal" value={l.unitPrice} onChange={(e) => updateLine(l.key, { unitPrice: e.target.value })} />
                    {foreign && l.unitPrice !== "" && rate > 0 && <span className="text-muted-foreground mt-1 block text-xs tabular-nums">= {rm4(round4(rmEach))}</span>}
                  </FormField>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove item"
                    disabled={lines.length === 1}
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                    className="mt-6 justify-self-end"
                  >
                    <Trash2 />
                  </Button>
                </div>
              );
            })}
          </div>
        </div>

        <FormField label="Notes (optional)" htmlFor="notes">
          <textarea
            id="notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="border-input focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-xs outline-none focus-visible:ring-[3px] md:text-sm"
          />
        </FormField>

        {isNew && (
          <div className="rounded-lg border p-4">
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" checked={arrived} onChange={(e) => setArrived(e.target.checked)} className="accent-primary mt-0.5 size-4" />
              <span>
                <span className="font-semibold">The goods have arrived already</span>
                <span className="text-muted-foreground block">Receives everything now, so you can skip the Receive step.</span>
              </span>
            </label>
            {arrived && (
              <div className="mt-4 flex flex-col gap-4">
                <FormField label="Arrived on" htmlFor="receivedOn" error={errors["receive.receivedOn"]} className="sm:max-w-48">
                  <Input id="receivedOn" type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
                </FormField>
                <ExtraCosts costs={costs} setCosts={setCosts} errors={errors} prefix="receive.costs" />
              </div>
            )}
          </div>
        )}

        {formError && <p className="text-destructive text-sm">{formError}</p>}
        <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 border-t pt-4 text-base">
          {foreign && (
            <span>
              <span className="text-muted-foreground mr-2">Paid</span>
              <span className="font-semibold tabular-nums">{money(currency, totalPaid)}</span>
            </span>
          )}
          <span>
            <span className="text-muted-foreground mr-2">{foreign ? "In RM" : "Paid"}</span>
            <span className="font-bold tabular-nums">{rate > 0 ? formatRM(totalPaid * rate) : "—"}</span>
          </span>
          {isNew && arrived && extras > 0 && (
            <span>
              <span className="text-muted-foreground mr-2">Landed</span>
              <span className="font-bold tabular-nums">{formatRM(totalPaid * rate + extras)}</span>
            </span>
          )}
        </div>
      </form>
    </Modal>
  );
}

function ReceiveDialog({ po, onClose, onDone }) {
  const [receivedOn, setReceivedOn] = useState(localISODate());
  const [qtys, setQtys] = useState(() => Object.fromEntries(po.lines.map((l) => [l.id, String(l.remaining)])));
  const [costs, setCosts] = useState([emptyCost()]);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const open = po.lines.filter((l) => l.remaining > 0);
  const extras = costs.reduce((s, c) => s + toNum(c.amount), 0);
  const now = open.map((l) => ({ line: l, qty: Math.max(0, Math.floor(toNum(qtys[l.id]))) }));
  const counted = now.filter((n) => n.qty > 0);
  const landed = landedCosts(
    counted.map((n) => ({ unitCost: n.line.unitCost, qty: n.qty })),
    extras,
  );
  const landedBy = new Map(counted.map((n, i) => [n.line.id, landed[i]]));
  const pieces = counted.reduce((s, n) => s + n.qty, 0);
  const goods = counted.reduce((s, n) => s + n.qty * n.line.unitCost, 0);

  async function onSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError("");
    try {
      const saved = await receiveGoods(po.id, {
        receivedOn,
        note,
        costs: costsBody(costs),
        lines: open.map((l) => ({ lineId: l.id, qty: qtys[l.id] === "" ? 0 : Number(qtys[l.id]) })),
      });
      onDone(saved);
    } catch (err) {
      setErrors(err.body?.fields ?? err.data?.fields ?? {});
      setFormError(err.message);
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Receive goods for ${po.poNumber}`}
      className="max-w-3xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="receive-form" disabled={saving || pieces === 0}>
            <PackageCheck />
            Receive {plural(pieces, "piece")}
          </Button>
        </>
      }
    >
      <form id="receive-form" onSubmit={onSubmit} className="flex flex-col gap-5">
        <p className="text-muted-foreground text-sm">
          {po.supplier} · paid {formatDate(po.orderDate)}
          {po.currency !== "MYR" && ` · paid ${money(po.currency, po.totalPaid)} at RM ${po.exchangeRate} = ${formatRM(po.total)}`}. Enter what arrived; the rest stays on the way.
        </p>
        <FormField label="Arrived on" htmlFor="receivedOn" error={errors.receivedOn} className="sm:max-w-48">
          <Input id="receivedOn" type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
        </FormField>

        <div className="overflow-x-auto rounded-lg border">
          {errors.lines && <p className="text-destructive px-3 pt-2 text-sm">{errors.lines}</p>}
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-muted-foreground text-left text-xs font-semibold uppercase">
              <tr>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2 text-right">Bought</th>
                <th className="px-3 py-2 text-right">Arrived</th>
                <th className="px-3 py-2 text-right">Receive now</th>
                <th className="px-3 py-2 text-right">Goods RM / pc</th>
                <th className="px-3 py-2 text-right">Landed RM / pc</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {open.map((l, i) => (
                <tr key={l.id}>
                  <td className="px-3 py-2">
                    {l.description}
                    <span className="text-muted-foreground block font-mono text-xs">{l.sku ?? "custom item"}</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.qty)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.receivedQty)}</td>
                  <td className="px-3 py-2 text-right">
                    <Input
                      type="number"
                      min="0"
                      max={l.remaining}
                      step="1"
                      value={qtys[l.id]}
                      onChange={(e) => setQtys((q) => ({ ...q, [l.id]: e.target.value }))}
                      className="ml-auto w-24 text-right"
                      aria-label={`Receive now: ${l.description}`}
                    />
                    {errors[`lines.${i}.qty`] && <span className="text-destructive block text-xs">{errors[`lines.${i}.qty`]}</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{rm4(l.unitCost)}</td>
                  <td className="text-primary px-3 py-2 text-right font-semibold tabular-nums">{landedBy.has(l.id) ? rm4(landedBy.get(l.id)) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ExtraCosts costs={costs} setCosts={setCosts} errors={errors} prefix="costs" />

        <FormField label="Note (optional)" htmlFor="receiptNote">
          <Input id="receiptNote" value={note} placeholder="e.g. Shipment 1 of 2, tracking no." onChange={(e) => setNote(e.target.value)} />
        </FormField>

        {formError && <p className="text-destructive text-sm">{formError}</p>}
        <div className="bg-muted/40 grid gap-1 rounded-lg p-3 text-sm sm:grid-cols-3">
          <span>
            <span className="text-muted-foreground">Goods </span>
            <span className="font-semibold tabular-nums">{formatRM(goods)}</span>
          </span>
          <span>
            <span className="text-muted-foreground">Extra costs </span>
            <span className="font-semibold tabular-nums">{formatRM(extras)}</span>
            {goods > 0 && extras > 0 && <span className="text-muted-foreground text-xs"> ({((extras / goods) * 100).toFixed(2)}% of goods)</span>}
          </span>
          <span>
            <span className="text-muted-foreground">Landed </span>
            <span className="font-bold tabular-nums">{formatRM(goods + extras)}</span>
          </span>
        </div>
      </form>
    </Modal>
  );
}

function DetailDialog({ po, onClose, onChanged }) {
  const [undoing, setUndoing] = useState(null);
  const [error, setError] = useState("");
  const lineById = new Map(po.lines.map((l) => [l.id, l]));

  async function undo(receipt) {
    setUndoing(receipt.id);
    setError("");
    try {
      await undoReceipt(po.id, receipt.id);
      onChanged(`${po.poNumber}: receipt of ${formatDate(receipt.receivedOn)} undone. Its pieces came back out of costing at the cost they came in at.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setUndoing(null);
    }
  }

  return (
    <Modal open onClose={onClose} title={`${po.poNumber} · ${po.supplier}`} className="max-w-3xl">
      <div className="flex flex-col gap-5 text-sm">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <StatusPill status={po.status} />
          <span>
            <span className="text-muted-foreground">Paid </span>
            {formatDate(po.orderDate)}
          </span>
          <span className="tabular-nums">
            {po.currency !== "MYR" && `${money(po.currency, po.totalPaid)} at RM ${po.exchangeRate} per ${curLabel(po.currency)} = `}
            <span className="font-semibold">{formatRM(po.total)}</span>
          </span>
          {po.paymentRef && <span className="text-muted-foreground">Ref {po.paymentRef}</span>}
        </div>
        {po.notes && <p className="text-muted-foreground whitespace-pre-line">{po.notes}</p>}

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full">
            <thead className="bg-muted/60 text-muted-foreground text-left text-xs font-semibold uppercase">
              <tr>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2 text-right">Bought</th>
                <th className="px-3 py-2 text-right">Arrived</th>
                <th className="px-3 py-2 text-right">Price each</th>
                <th className="px-3 py-2 text-right">RM / pc</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {po.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2">
                    {l.description}
                    <span className="text-muted-foreground block font-mono text-xs">{l.sku ?? "custom item"}</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.qty)}</td>
                  <td className={cn("px-3 py-2 text-right tabular-nums", l.remaining > 0 && po.status !== "cancelled" && "text-amber-800")}>{formatNumber(l.receivedQty)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(po.currency, l.unitPrice)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{rm4(l.unitCost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <h3 className="mb-2 font-semibold">Receipts</h3>
          {po.receipts.length === 0 && <p className="text-muted-foreground">Nothing has arrived yet.</p>}
          <div className="flex flex-col gap-3">
            {po.receipts.map((r) => (
              <div key={r.id} className="rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      {formatDate(r.receivedOn)} · {plural(r.pieces, "piece")}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {r.costs.length ? r.costs.map((c) => `${c.label} ${formatRM(c.amount)}`).join(" · ") : "No extra costs"}
                      {r.note && ` · ${r.note}`}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => undo(r)} disabled={undoing != null} title="Undo a receipt entered by mistake">
                    <Undo2 />
                    Undo
                  </Button>
                </div>
                <ul className="mt-2 divide-y text-xs">
                  {r.lines.map((rl) => (
                    <li key={rl.lineId} className="flex justify-between gap-3 py-1">
                      <span className="truncate">{lineById.get(rl.lineId)?.description}</span>
                      <span className="tabular-nums whitespace-nowrap">
                        {formatNumber(rl.qty)} × <span className="font-semibold">{rm4(rl.landedUnitCost)}</span> landed
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        {error && <p className="text-destructive rounded-md bg-red-50 px-3 py-2">{error}</p>}
      </div>
    </Modal>
  );
}
