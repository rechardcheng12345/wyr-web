import ExcelJS from "exceljs";
import { prisma } from "./db.js";
import { FEE_PARTS } from "./fees.js";

// Income / settlement report import: the real fees, adjustments and payout of marketplace orders, from the
// file each platform's seller centre exports. No platform's layout is assumed: the owner maps the file's
// columns once (order number, which columns are which fee, payout, payout date) and the mapping is saved
// per platform (FeeReportPreset). Two layouts are supported, because reports come both ways:
//   wide: one row per order (or several rows per order, summed), one column per fee;
//   long: one row per fee line, with a "type" column whose values are mapped to fees, and an amount column.
// Matched orders get fees_source "report"; the order push no longer overwrites them (routes/sync.js).

export const CATEGORIES = [...FEE_PARTS, "payout", "ignore"];
const MAX_ROWS = 100_000;
const MAX_DISTINCT = 80;
const PREVIEW_ORDERS = 500;
const round2 = (n) => Math.round(n * 100) / 100;

export class ReportError extends Error {}

// ---------------------------------------------------------------------------
// Reading files: every sheet as rows of plain values (string, number, Date or null).

function plain(v) {
  if (v == null) return null;
  if (v instanceof Date || typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "object") {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return v.result instanceof Date || typeof v.result !== "object" ? (v.result ?? null) : null;
    if ("text" in v) return typeof v.text === "string" ? v.text : plain(v.text);
    if ("error" in v) return null;
    return null;
  }
  const s = String(v);
  return s === "" ? null : s;
}

/** A small CSV reader: quotes, doubled quotes, CRLF, a BOM, and comma, semicolon or tab separators. */
export function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const sep = [",", ";", "\t"].reduce((best, s) => (firstLine.split(s).length > firstLine.split(best).length ? s : best), ",");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((v) => (v.trim() === "" ? null : v.trim())));
}

/** [{ name, rows }] for an .xlsx or .csv file. */
export async function readTables(buffer, fileName = "") {
  const looksXlsx = buffer.length > 4 && buffer[0] === 0x50 && buffer[1] === 0x4b; // "PK": a zip, so xlsx
  if (looksXlsx) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buffer);
    } catch {
      throw new ReportError("This Excel file couldn't be read. Open it and save it again as Excel Workbook (.xlsx).");
    }
    return wb.worksheets.map((ws) => {
      const rows = [];
      ws.eachRow({ includeEmpty: true }, (r, n) => {
        if (n > MAX_ROWS) return;
        const values = [];
        r.eachCell({ includeEmpty: true }, (cell, col) => {
          values[col - 1] = plain(cell.value);
        });
        rows[n - 1] = Array.from(values, (v) => v ?? null);
      });
      return { name: ws.name, rows: Array.from(rows, (r) => r ?? []) };
    });
  }
  if (buffer[0] === 0xd0 && buffer[1] === 0xcf) throw new ReportError("This is an old .xls file. Open it in Excel or Google Sheets and save it as .xlsx or .csv, then upload that.");
  const text = buffer.toString("utf8");
  if (/\u0000/.test(text.slice(0, 2000))) throw new ReportError("This file isn't an Excel (.xlsx) or CSV file.");
  return [{ name: fileName.replace(/\.[^.]+$/, "") || "CSV", rows: parseCsv(text).slice(0, MAX_ROWS) }];
}

// ---------------------------------------------------------------------------
// Values

/** An amount as people and exports write it: 12.5, "1,234.50", "RM -3.00", "(3.00)", "-". null when blank. */
export function amount(v) {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v !== "string") return NaN;
  let s = v.trim().replace(/^(RM|MYR)\s*/i, "").replace(/\s*(RM|MYR)$/i, "").replace(/,/g, "").replace(/\s/g, "");
  if (s === "" || s === "-" || s === "--") return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/^(RM|MYR)/i, "");
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

/** An order number cell as text. Numbers (Lazada's are long digits) are written out in full. */
export function orderNumber(v) {
  if (v == null) return null;
  if (typeof v === "number") return Number.isSafeInteger(v) ? String(v) : null;
  const s = String(v).trim().replace(/^'+/, "").replace(/^"(.*)"$/, "$1").trim();
  return s || null;
}

/** A payout date: an Excel date, or text like 2026-11-30, 2026-11-30 14:05 or 30/11/2026, in Malaysia time. */
export function payoutDate(v) {
  if (v == null) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return myTime(m[1], m[2], m[3], m[4], m[5], m[6]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return myTime(m[3], m[2], m[1], m[4], m[5], m[6]);
  return undefined;
}

function myTime(y, mo, d, h = "0", mi = "0", s = "0") {
  const pad = (x) => String(x ?? 0).padStart(2, "0");
  const t = Date.parse(`${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(s)}+08:00`);
  return Number.isNaN(t) ? undefined : new Date(t);
}

const display = (v) => (v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 16).replace("T", " ") : String(v)).slice(0, 60);

// ---------------------------------------------------------------------------
// Inspecting: the header row and what each column holds, for the mapping form.

/** The header row: the first of the top 30 with 3+ text cells and an "order" heading, else the most text cells. */
export function findHeaderRow(rows) {
  let best = 0;
  let bestScore = 0;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const texts = (rows[i] ?? []).filter((v) => typeof v === "string" && v.trim() && Number.isNaN(Number(v)));
    if (texts.length >= 3 && texts.some((t) => /order|订单|pesanan/i.test(t))) return i;
    if (texts.length > bestScore) {
      best = i;
      bestScore = texts.length;
    }
  }
  return best;
}

function headers(rows, headerRow) {
  const raw = rows[headerRow] ?? [];
  const width = rows.slice(headerRow, headerRow + 200).reduce((w, r) => Math.max(w, r?.length ?? 0), raw.length);
  const seen = new Map();
  return Array.from({ length: width }, (_, i) => {
    const base = display(raw[i]).trim() || `Column ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base} (${n})` : base;
  });
}

export function inspect(tables, { sheet, headerRow } = {}) {
  const usable = tables.filter((t) => t.rows.some((r) => r.some((v) => v != null)));
  if (!usable.length) throw new ReportError("The file is empty.");
  const t = usable.find((x) => x.name === sheet) ?? usable[0];
  const h = Number.isInteger(headerRow) && headerRow >= 0 && headerRow < t.rows.length ? headerRow : findHeaderRow(t.rows);
  const data = t.rows.slice(h + 1).filter((r) => r.some((v) => v != null));
  const columns = headers(t.rows, h).map((name, index) => {
    const values = data.map((r) => r[index]).filter((v) => v != null);
    const texts = [...new Set(values.filter((v) => typeof v === "string" && Number.isNaN(amount(v)) === true).map((v) => v.trim()))];
    const numeric = values.length > 0 && values.filter((v) => !Number.isNaN(amount(v))).length / values.length > 0.8;
    return { index, name, samples: values.slice(0, 3).map(display), numeric, distinct: !numeric && texts.length <= MAX_DISTINCT ? texts.sort() : null };
  });
  return { sheets: usable.map((x) => x.name), sheet: t.name, headerRow: h, dataRows: data.length, columns };
}

// ---------------------------------------------------------------------------
// Mapping config

/**
 * { sheet, headerRow, orderCol, layout: "wide" | "long", columns: { [colIndex]: category } (wide),
 *   typeCol, amountCol, types: { [typeValue]: category } (long), payoutDateCol, negativeIsCharge }
 */
export function parseConfig(raw) {
  const c = raw && typeof raw === "object" ? raw : null;
  if (!c) throw new ReportError("Missing column mapping");
  const col = (v, label, required = true) => {
    if (v == null || v === "") {
      if (required) throw new ReportError(`Pick the ${label} column`);
      return null;
    }
    if (!Number.isInteger(v) || v < 0 || v > 500) throw new ReportError(`Pick the ${label} column`);
    return v;
  };
  const cat = (v) => {
    if (!CATEGORIES.includes(v)) throw new ReportError(`Unknown fee type: ${v}`);
    return v;
  };
  const config = {
    sheet: typeof c.sheet === "string" ? c.sheet.slice(0, 100) : null,
    headerRow: Number.isInteger(c.headerRow) && c.headerRow >= 0 ? c.headerRow : 0,
    orderCol: col(c.orderCol, "order number"),
    layout: c.layout === "long" ? "long" : "wide",
    payoutDateCol: col(c.payoutDateCol, "payout date", false),
    negativeIsCharge: c.negativeIsCharge === true,
    // The column headings it was made for: the page reuses a saved mapping only on a file that matches.
    headerNames: Array.isArray(c.headerNames) ? c.headerNames.slice(0, 500).map((h) => String(h).slice(0, 100)) : [],
  };
  if (config.layout === "wide") {
    const entries = Object.entries(c.columns ?? {}).filter(([, v]) => v && v !== "ignore");
    if (!entries.length) throw new ReportError("Map at least one column to a fee or the payout");
    config.columns = Object.fromEntries(entries.map(([k, v]) => [String(col(Number(k), "fee")), cat(v)]));
  } else {
    config.typeCol = col(c.typeCol, "fee type");
    config.amountCol = col(c.amountCol, "amount");
    const entries = Object.entries(c.types ?? {}).filter(([k]) => k.length <= 200);
    config.types = Object.fromEntries(entries.map(([k, v]) => [k, cat(v)]));
    if (!Object.values(config.types).some((v) => v !== "ignore")) throw new ReportError("Map at least one fee type to a fee or the payout");
  }
  return config;
}

// ---------------------------------------------------------------------------
// Planning: what the file says each order was charged and paid, and which saved orders it matches.

export async function planReport(tables, platform, config) {
  const t = tables.find((x) => x.name === config.sheet) ?? tables[0];
  if (!t) throw new ReportError("The file is empty.");
  const byOrder = new Map();
  const unmappedTypes = new Map();
  const counts = { rows: 0, noOrderNo: 0, badAmounts: 0, badDates: 0 };
  const entry = (no) => {
    let e = byOrder.get(no);
    if (!e) {
      e = { orderNo: no, parts: Object.fromEntries(FEE_PARTS.map((k) => [k, 0])), payout: null, payoutAt: null, lines: 0 };
      byOrder.set(no, e);
    }
    return e;
  };
  const add = (e, category, value) => {
    if (category === "ignore") return;
    if (category === "payout") e.payout = (e.payout ?? 0) + value;
    else e.parts[category] += config.negativeIsCharge ? -value : value;
  };

  for (const row of t.rows.slice(config.headerRow + 1)) {
    if (!row.some((v) => v != null)) continue;
    counts.rows++;
    const no = orderNumber(row[config.orderCol]);
    const pairs =
      config.layout === "wide"
        ? Object.entries(config.columns).map(([idx, category]) => [category, row[Number(idx)]])
        : (() => {
            const type = row[config.typeCol] == null ? "" : String(row[config.typeCol]).trim();
            const category = config.types[type];
            if (category == null) {
              if (type) unmappedTypes.set(type, (unmappedTypes.get(type) ?? 0) + 1);
              return [];
            }
            return [[category, row[config.amountCol]]];
          })();
    const values = pairs.map(([category, v]) => [category, amount(v)]).filter(([, v]) => v !== null);
    if (!no) {
      if (values.some(([, v]) => v)) counts.noOrderNo++;
      continue;
    }
    const e = entry(no);
    e.lines++;
    for (const [category, v] of values) {
      if (Number.isNaN(v)) counts.badAmounts++;
      else add(e, category, v);
    }
    if (config.payoutDateCol != null) {
      const d = payoutDate(row[config.payoutDateCol]);
      if (d === undefined) counts.badDates++;
      else if (d && (!e.payoutAt || d > e.payoutAt)) e.payoutAt = d;
    }
  }

  const found = new Map();
  const keys = [...byOrder.keys()];
  for (let i = 0; i < keys.length; i += 1000) {
    const rows = await prisma.marketplaceOrder.findMany({
      where: { platform, orderNo: { in: keys.slice(i, i + 1000) } },
      select: { id: true, orderNo: true, status: true, feesSource: true, feeCommission: true, feeTransaction: true, feeService: true, feePromotion: true, feeAffiliate: true, feeShipping: true, sellerVoucher: true, feeOther: true },
    });
    for (const r of rows) found.set(r.orderNo.toLowerCase(), r);
  }

  const orders = [...byOrder.values()].map((e) => {
    for (const k of FEE_PARTS) e.parts[k] = round2(e.parts[k]);
    const total = round2(Object.values(e.parts).reduce((s, v) => s + v, 0));
    const match = found.get(e.orderNo.toLowerCase());
    const before = match?.feesSource
      ? round2([match.feeCommission, match.feeTransaction, match.feeService, match.feePromotion, match.feeAffiliate, match.feeShipping, match.sellerVoucher, match.feeOther].reduce((s, v) => s + Number(v ?? 0), 0))
      : null;
    return {
      orderNo: match?.orderNo ?? e.orderNo,
      id: match?.id ?? null,
      status: match?.status ?? null,
      parts: e.parts,
      total,
      payout: e.payout == null ? null : round2(e.payout),
      payoutAt: e.payoutAt,
      before: match ? { source: match.feesSource ?? "estimate", total: before } : null,
    };
  });
  const matched = orders.filter((o) => o.id != null);
  return {
    counts: { ...counts, orders: orders.length, matched: matched.length, notFound: orders.length - matched.length },
    totals: {
      fees: round2(matched.reduce((s, o) => s + o.total, 0)),
      payout: matched.some((o) => o.payout != null) ? round2(matched.reduce((s, o) => s + (o.payout ?? 0), 0)) : null,
    },
    unmappedTypes: [...unmappedTypes].map(([value, rows]) => ({ value, rows })).sort((a, b) => b.rows - a.rows),
    orders,
  };
}

/** Saves the matched orders' fees (and payout, if mapped), the mapping as the platform's preset, and a history row. */
export async function applyReport(platform, fileName, config, plan) {
  const matched = plan.orders.filter((o) => o.id != null);
  const mapsPayout = config.layout === "wide" ? Object.values(config.columns).includes("payout") : Object.values(config.types).includes("payout");
  await prisma.$transaction(
    async (tx) => {
      for (const o of matched) {
        await tx.marketplaceOrder.update({
          where: { id: o.id },
          data: {
            feeCommission: o.parts.commission,
            feeTransaction: o.parts.transaction,
            feeService: o.parts.service,
            feeAffiliate: o.parts.affiliate,
            feeShipping: o.parts.shipping,
            feePromotion: o.parts.promotion,
            sellerVoucher: o.parts.sellerVoucher,
            feeOther: o.parts.other,
            feesSource: "report",
            feesFinal: true,
            ...(mapsPayout && o.payout != null && { payout: o.payout }),
            ...(config.payoutDateCol != null && o.payoutAt && { paidOutAt: o.payoutAt }),
          },
        });
      }
      await tx.feeReportPreset.upsert({ where: { platform }, create: { platform, config }, update: { config } });
      await tx.feeReportImport.create({
        data: { platform, fileName: fileName.slice(0, 255) || "report", ordersUpdated: matched.length, notFound: plan.counts.notFound, feesTotal: plan.totals.fees, payoutTotal: plan.totals.payout },
      });
    },
    { timeout: 120_000 },
  );
  return matched.length;
}

export const previewOrders = (plan) => ({ ...plan, orders: plan.orders.slice(0, PREVIEW_ORDERS), shownOrders: Math.min(plan.orders.length, PREVIEW_ORDERS) });
