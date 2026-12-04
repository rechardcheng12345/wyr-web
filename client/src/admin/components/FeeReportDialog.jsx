import { ArrowLeft, Check, FileUp, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatNumber, formatRM } from "../format";
import { listReportImports, sendFeeReport } from "../services/marketplaceService";
import { Select } from "./FormField";
import { Modal } from "./Modal";

// Income / settlement report upload (server/src/fee-reports.js). No platform's layout is built in: the
// owner maps the file's columns once and the mapping is saved per platform, then reused whenever a
// later file has the same columns.

const PLATFORMS = { shopee: "Shopee", lazada: "Lazada", tiktok: "TikTok Shop" };
const CATEGORY_LABELS = {
  ignore: "Not a fee (ignore)",
  commission: "Commission",
  transaction: "Transaction / payment fee",
  service: "Service programme fee",
  promotion: "Promotion / campaign charge",
  affiliate: "Affiliate commission",
  shipping: "Shipping paid by you",
  sellerVoucher: "Your voucher / discount",
  other: "Other adjustment",
  payout: "Payout (what you received)",
};
const CATEGORY_ORDER = ["ignore", "commission", "transaction", "service", "promotion", "affiliate", "shipping", "sellerVoucher", "other", "payout"];
const plural = (n, word) => `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;
const signedRM = (n) => (n < 0 ? `−${formatRM(-n)}` : formatRM(n));

const emptyConfig = () => ({ orderCol: "", layout: "wide", columns: {}, typeCol: "", amountCol: "", types: {}, payoutDateCol: "", negativeIsCharge: false });

/** A saved mapping fits this file when every column it uses still has the same heading at the same place. */
function presetFits(preset, info) {
  if (!preset?.headerNames?.length) return false;
  const used = [preset.orderCol, preset.typeCol, preset.amountCol, preset.payoutDateCol, ...Object.keys(preset.columns ?? {}).map(Number)].filter((i) => i != null && i !== "");
  return used.every((i) => info.columns[i]?.name === preset.headerNames[i]);
}

function fromPreset(p) {
  return {
    ...emptyConfig(),
    orderCol: p.orderCol,
    layout: p.layout,
    columns: p.columns ?? {},
    typeCol: p.typeCol ?? "",
    amountCol: p.amountCol ?? "",
    types: p.types ?? {},
    payoutDateCol: p.payoutDateCol ?? "",
    negativeIsCharge: Boolean(p.negativeIsCharge),
  };
}

export function FeeReportDialog({ onClose, onApplied }) {
  const [platform, setPlatform] = useState("shopee");
  const [file, setFile] = useState(null);
  const [info, setInfo] = useState(null);
  const [config, setConfig] = useState(emptyConfig);
  const [usingPreset, setUsingPreset] = useState(false);
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [headerInput, setHeaderInput] = useState("");

  useEffect(() => {
    listReportImports()
      .then(setHistory)
      .catch(() => setHistory([]));
  }, []);

  async function readFile(f, opts = {}) {
    setBusy(true);
    setError("");
    setPlan(null);
    try {
      let data = await sendFeeReport("inspect", platform, f, opts);
      const p = data.preset;
      // First read of a file: try the saved mapping's sheet and heading row before guessing.
      if (p && opts.sheet == null && opts.headerRow == null && data.sheets.includes(p.sheet) && (p.sheet !== data.sheet || p.headerRow !== data.headerRow)) {
        const again = await sendFeeReport("inspect", platform, f, { sheet: p.sheet, headerRow: p.headerRow });
        if (presetFits(p, again)) data = again;
      }
      setInfo(data);
      setHeaderInput(String(data.headerRow + 1));
      if (data.preset && data.preset.sheet === data.sheet && data.preset.headerRow === data.headerRow && presetFits(data.preset, data)) {
        setConfig(fromPreset(data.preset));
        setUsingPreset(true);
      } else {
        setConfig(emptyConfig());
        setUsingPreset(false);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const request = () => ({
    sheet: info.sheet,
    headerRow: info.headerRow,
    orderCol: config.orderCol === "" ? null : Number(config.orderCol),
    layout: config.layout,
    columns: config.columns,
    typeCol: config.typeCol === "" ? null : Number(config.typeCol),
    amountCol: config.amountCol === "" ? null : Number(config.amountCol),
    types: config.types,
    payoutDateCol: config.payoutDateCol === "" ? null : Number(config.payoutDateCol),
    negativeIsCharge: config.negativeIsCharge,
    headerNames: info.columns.map((c) => c.name),
  });

  async function run(step) {
    setBusy(true);
    setError("");
    try {
      const data = await sendFeeReport(step, platform, file, { config: request() });
      if (step === "apply") {
        onApplied(`Saved real fees for ${plural(data.updated, "order")} from ${file.name}${data.counts.notFound ? `; ${plural(data.counts.notFound, "order")} in the file aren't on the site yet` : ""}. The mapping is saved for the next ${PLATFORMS[platform]} report.`);
        return;
      }
      setPlan(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const set = (patch) => {
    setConfig((c) => ({ ...c, ...patch }));
    setPlan(null);
  };
  const typeColumn = info && config.typeCol !== "" ? info.columns[Number(config.typeCol)] : null;
  const mappedFees =
    config.layout === "wide"
      ? Object.values(config.columns).filter((v) => v && v !== "ignore").length
      : Object.values(config.types).filter((v) => v && v !== "ignore").length;
  const canPreview = info && config.orderCol !== "" && mappedFees > 0 && (config.layout === "wide" || (config.typeCol !== "" && config.amountCol !== ""));

  // A hint for the sign: most fee amounts in the file below zero means charges are shown as negatives.
  const negativeHint = useMemo(() => {
    if (!info || config.layout !== "wide") return null;
    const samples = Object.entries(config.columns)
      .filter(([, v]) => v && v !== "ignore" && v !== "payout")
      .flatMap(([i]) => info.columns[Number(i)]?.samples ?? [])
      .map((s) => Number(String(s).replace(/[^0-9.()-]/g, "").replace(/^\((.*)\)$/, "-$1")))
      .filter((n) => Number.isFinite(n) && n !== 0);
    if (samples.length < 2) return null;
    return samples.filter((n) => n < 0).length > samples.length / 2;
  }, [info, config.layout, config.columns]);

  const columnOptions = (filter = () => true) =>
    info.columns.filter(filter).map((c) => (
      <option key={c.index} value={c.index}>
        {c.name}
        {c.samples.length ? ` — e.g. ${c.samples[0]}` : ""}
      </option>
    ));

  return (
    <Modal
      open
      onClose={onClose}
      title="Upload income report"
      className="sm:max-w-4xl"
      footer={
        <>
          {plan ? (
            <Button variant="outline" onClick={() => setPlan(null)} disabled={busy}>
              <ArrowLeft />
              Change mapping
            </Button>
          ) : (
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
          )}
          {plan ? (
            <Button onClick={() => run("apply")} disabled={busy || plan.counts.matched === 0}>
              {busy ? <Loader2 className="animate-spin" /> : <Check />}
              Save real fees for {plural(plan.counts.matched, "order")}
            </Button>
          ) : (
            <Button onClick={() => run("preview")} disabled={busy || !canPreview}>
              {busy && info && <Loader2 className="animate-spin" />}
              Preview
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-5 text-sm">
        {!info && (
          <>
            <p className="text-muted-foreground">
              Upload the income or settlement report from the platform's seller centre (Excel .xlsx or .csv). The first time, you tell the site which column is the order number
              and which columns are fees; it remembers that for the next report from the same platform. Fees from a report replace estimates and the fees your pump sent.
            </p>
            <div className="grid gap-3 sm:grid-cols-[12rem_1fr] sm:items-end">
              <label>
                <span className="mb-1 block font-medium">Platform</span>
                <Select value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform">
                  {Object.entries(PLATFORMS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                <span className="mb-1 block font-medium">Report file</span>
                <Input
                  type="file"
                  accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setFile(f);
                      readFile(f);
                    }
                  }}
                  aria-label="Report file"
                />
              </label>
            </div>
            {busy && (
              <p className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin" />
                Reading the file…
              </p>
            )}
            {history.length > 0 && (
              <div>
                <p className="text-muted-foreground mb-1 text-xs font-semibold uppercase">Recent uploads</p>
                <ul className="divide-y rounded-md border text-xs">
                  {history.slice(0, 6).map((h) => (
                    <li key={h.id} className="flex flex-wrap justify-between gap-2 px-3 py-1.5">
                      <span>
                        {PLATFORMS[h.platform]} · {h.fileName}
                      </span>
                      <span className="text-muted-foreground">
                        {plural(h.ordersUpdated, "order")} · fees {formatRM(h.feesTotal)} · {new Date(h.createdAt).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {info && !plan && (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <p className="mr-auto">
                <FileUp className="text-muted-foreground mr-1 inline size-4" />
                <span className="font-medium">{file.name}</span> · {PLATFORMS[platform]} · {plural(info.dataRows, "row")}
              </p>
              {info.sheets.length > 1 && (
                <label>
                  <span className="mb-1 block text-xs font-medium">Sheet</span>
                  <Select value={info.sheet} onChange={(e) => readFile(file, { sheet: e.target.value })} className="h-8 w-48" aria-label="Sheet">
                    {info.sheets.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
              <label>
                <span className="mb-1 block text-xs font-medium">Headings are on row</span>
                <div className="flex gap-1">
                  <Input type="number" min="1" value={headerInput} onChange={(e) => setHeaderInput(e.target.value)} className="h-8 w-20" aria-label="Header row" />
                  <Button size="sm" variant="outline" onClick={() => readFile(file, { sheet: info.sheet, headerRow: Math.max(0, Number(headerInput) - 1) })} disabled={busy}>
                    Re-read
                  </Button>
                </div>
              </label>
            </div>

            {usingPreset ? (
              <p className="rounded-md bg-emerald-50 px-3 py-2 text-emerald-800">Using the mapping saved from your last {PLATFORMS[platform]} report. Check it, then preview.</p>
            ) : (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                {info.preset ? `This file's columns differ from your last ${PLATFORMS[platform]} report, so map them again.` : `First ${PLATFORMS[platform]} report: map its columns once.`} Below each
                column is an example value from the file.
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                <span className="mb-1 block font-medium">Order number column</span>
                <Select value={config.orderCol} onChange={(e) => set({ orderCol: e.target.value })} aria-label="Order number column">
                  <option value="">Pick…</option>
                  {columnOptions()}
                </Select>
              </label>
              <label>
                <span className="mb-1 block font-medium">Payout date column (optional)</span>
                <Select value={config.payoutDateCol} onChange={(e) => set({ payoutDateCol: e.target.value })} aria-label="Payout date column">
                  <option value="">None</option>
                  {columnOptions()}
                </Select>
              </label>
            </div>

            <fieldset>
              <legend className="mb-1 font-medium">How the file lists fees</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                {[
                  ["wide", "A column for each fee (one row per order)"],
                  ["long", "A fee type column and an amount column (one row per fee)"],
                ].map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2">
                    <input type="radio" name="layout" checked={config.layout === value} onChange={() => set({ layout: value })} className="accent-primary" />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            {config.layout === "wide" ? (
              <div className="max-h-80 overflow-auto rounded-md border">
                <table className="w-full">
                  <thead className="bg-muted/60 text-muted-foreground sticky top-0 text-left text-xs font-semibold uppercase">
                    <tr>
                      <th className="px-3 py-2">Column in the file</th>
                      <th className="px-3 py-2">Example</th>
                      <th className="px-3 py-2">Is</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {info.columns
                      .filter((c) => c.numeric && String(c.index) !== String(config.orderCol))
                      .map((c) => (
                        <tr key={c.index} className={cn(config.columns[c.index] && config.columns[c.index] !== "ignore" && "bg-accent/30")}>
                          <td className="px-3 py-1.5">{c.name}</td>
                          <td className="text-muted-foreground px-3 py-1.5 text-xs tabular-nums">{c.samples.join(", ")}</td>
                          <td className="px-3 py-1.5">
                            <Select
                              value={config.columns[c.index] ?? "ignore"}
                              onChange={(e) => set({ columns: { ...config.columns, [c.index]: e.target.value } })}
                              className="h-8"
                              aria-label={`What ${c.name} is`}
                            >
                              {CATEGORY_ORDER.map((k) => (
                                <option key={k} value={k}>
                                  {CATEGORY_LABELS[k]}
                                </option>
                              ))}
                            </Select>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {!info.columns.some((c) => c.numeric) && <p className="text-muted-foreground p-3">No column holds amounts. Check the heading row above.</p>}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label>
                    <span className="mb-1 block font-medium">Fee type column</span>
                    <Select value={config.typeCol} onChange={(e) => set({ typeCol: e.target.value, types: {} })} aria-label="Fee type column">
                      <option value="">Pick…</option>
                      {columnOptions((c) => c.distinct)}
                    </Select>
                  </label>
                  <label>
                    <span className="mb-1 block font-medium">Amount column</span>
                    <Select value={config.amountCol} onChange={(e) => set({ amountCol: e.target.value })} aria-label="Amount column">
                      <option value="">Pick…</option>
                      {columnOptions((c) => c.numeric)}
                    </Select>
                  </label>
                </div>
                {typeColumn?.distinct && (
                  <div className="max-h-72 overflow-auto rounded-md border">
                    <table className="w-full">
                      <thead className="bg-muted/60 text-muted-foreground sticky top-0 text-left text-xs font-semibold uppercase">
                        <tr>
                          <th className="px-3 py-2">Type in the file</th>
                          <th className="px-3 py-2">Is</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {typeColumn.distinct.map((value) => (
                          <tr key={value}>
                            <td className="px-3 py-1.5">{value}</td>
                            <td className="px-3 py-1.5">
                              <Select value={config.types[value] ?? "ignore"} onChange={(e) => set({ types: { ...config.types, [value]: e.target.value } })} className="h-8" aria-label={`What ${value} is`}>
                                {CATEGORY_ORDER.map((k) => (
                                  <option key={k} value={k}>
                                    {CATEGORY_LABELS[k]}
                                  </option>
                                ))}
                              </Select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <label className="flex items-start gap-2">
              <input type="checkbox" checked={config.negativeIsCharge} onChange={(e) => set({ negativeIsCharge: e.target.checked })} className="accent-primary mt-0.5 size-4" />
              <span>
                Fees are shown as negative numbers in this file (e.g. −3.20 for a commission)
                {negativeHint != null && negativeHint !== config.negativeIsCharge && (
                  <span className="block text-xs text-amber-800">
                    {negativeHint ? "Most fee amounts in this file are negative: you probably want this ticked." : "Most fee amounts in this file are positive: you probably want this unticked."}
                  </span>
                )}
              </span>
            </label>
          </>
        )}

        {plan && (
          <div className="flex flex-col gap-3">
            <div className="bg-muted/40 grid gap-2 rounded-lg p-3 sm:grid-cols-4">
              <Stat label="Orders in the file" value={formatNumber(plan.counts.orders)} />
              <Stat label="On the site" value={formatNumber(plan.counts.matched)} />
              <Stat label="Fees for those" value={formatRM(plan.totals.fees)} />
              <Stat label="Payout for those" value={plan.totals.payout == null ? "not mapped" : signedRM(plan.totals.payout)} />
            </div>
            {plan.counts.notFound > 0 && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">
                {plural(plan.counts.notFound, "order")} in the file aren't on the site yet, so they're skipped. Upload the report again after your pump has sent them.
              </p>
            )}
            {(plan.counts.badAmounts > 0 || plan.counts.noOrderNo > 0 || plan.counts.badDates > 0 || plan.unmappedTypes.length > 0) && (
              <ul className="list-disc rounded-md bg-amber-50 py-2 pr-3 pl-7 text-amber-900">
                {plan.counts.noOrderNo > 0 && <li>{plural(plan.counts.noOrderNo, "row")} with amounts but no order number were skipped.</li>}
                {plan.counts.badAmounts > 0 && <li>{plural(plan.counts.badAmounts, "amount")} couldn't be read as numbers and were skipped.</li>}
                {plan.counts.badDates > 0 && <li>{plural(plan.counts.badDates, "payout date")} couldn't be read.</li>}
                {plan.unmappedTypes.length > 0 && (
                  <li>
                    Fee types not mapped, so not counted: {plan.unmappedTypes.slice(0, 8).map((t) => `${t.value} (${t.rows})`).join(", ")}
                    {plan.unmappedTypes.length > 8 ? ", …" : ""}
                  </li>
                )}
              </ul>
            )}
            <div className="max-h-80 overflow-auto rounded-md border">
              <table className="w-full">
                <thead className="bg-muted/60 text-muted-foreground sticky top-0 text-left text-xs font-semibold uppercase">
                  <tr>
                    <th className="px-3 py-2">Order</th>
                    <th className="px-3 py-2 text-right">Fees now</th>
                    <th className="px-3 py-2 text-right">From report</th>
                    <th className="px-3 py-2 text-right">Affiliate</th>
                    <th className="px-3 py-2 text-right">Other adj.</th>
                    <th className="px-3 py-2 text-right">Payout</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {plan.orders.map((o) => (
                    <tr key={o.orderNo} className={cn(!o.id && "text-muted-foreground")}>
                      <td className="px-3 py-1.5 font-mono text-xs">
                        {o.orderNo}
                        {!o.id && <span className="block font-sans text-[11px]">not on the site</span>}
                      </td>
                      <td className="px-3 py-1.5 text-right text-xs tabular-nums">
                        {o.before ? (o.before.total == null ? "estimate" : `${formatRM(o.before.total)} (${o.before.source === "sync" ? "pushed" : o.before.source})`) : "—"}
                      </td>
                      <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{signedRM(o.total)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{o.parts.affiliate ? signedRM(o.parts.affiliate) : "—"}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{o.parts.other ? signedRM(o.parts.other) : "—"}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{o.payout == null ? "—" : signedRM(o.payout)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {plan.shownOrders < plan.counts.orders && <p className="text-muted-foreground text-xs">Showing the first {formatNumber(plan.shownOrders)} orders; saving covers all of them.</p>}
          </div>
        )}

        {error && <p className="text-destructive rounded-md bg-red-50 px-3 py-2">{error}</p>}
      </div>
    </Modal>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="font-semibold tabular-nums">{value}</p>
    </div>
  );
}
