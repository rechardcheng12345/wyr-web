import express, { Router } from "express";
import ExcelJS from "exceljs";
import { requireAdmin } from "../auth.js";
import { costingStartedAt } from "../costing.js";
import { prisma } from "../db.js";
import { CATEGORIES, ReportError, applyReport, inspect, parseConfig, planReport, previewOrders, readTables } from "../fee-reports.js";
import { forFees, loadRateBook, orderDay, todayMY } from "../fee-rates.js";
import { FEE_PARTS, PLATFORMS, commissionOverrides, marketplaceCosts, orderMoney } from "../fees.js";

// Marketplace Orders page: synced Shopee/Lazada/TikTok orders with their sales, cost, fees and profit
// (src/fees.js), filtered, searched and paged; totals cover every order the filters match. Also the fee
// rates sheet (each product's own commission rate per platform) and the income report upload
// (src/fee-reports.js).

export const adminMarketplaceRouter = Router();
adminMarketplaceRouter.use(requireAdmin);

const STATUSES = ["unpaid", "paid", "shipped", "delivered", "completed", "cancelled", "returned"];
const PAGE_SIZES = [25, 50, 100, 200];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n) => Math.round(n * 100) / 100;
const num = (d) => (d == null ? null : Number(d));

/** Start of a Malaysia-time day, as a Date. */
const myDay = (iso, addDays = 0) => new Date(Date.parse(`${iso}T00:00:00+08:00`) + addDays * 86_400_000);

function filters(query) {
  const and = [];
  if (PLATFORMS.includes(query.platform)) and.push({ platform: query.platform });
  if (STATUSES.includes(query.status)) and.push({ status: query.status });
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  if (q) and.push({ OR: [{ orderNo: { contains: q } }, { buyerName: { contains: q } }, { items: { some: { sku: { contains: q } } } }] });
  const from = DATE_RE.test(query.from ?? "") ? myDay(query.from) : null;
  const to = DATE_RE.test(query.to ?? "") ? myDay(query.to, 1) : null;
  if (from || to) {
    const range = { ...(from && { gte: from }), ...(to && { lt: to }) };
    and.push({ OR: [{ orderedAt: range }, { orderedAt: null, createdAt: range }] });
  }
  if (query.problem === "unmatched") and.push({ items: { some: { variantId: null, noStock: false } } });
  return and.length ? { AND: and } : {};
}

adminMarketplaceRouter.get("/orders", async (req, res, next) => {
  try {
    const pageSize = PAGE_SIZES.includes(Number(req.query.pageSize)) ? Number(req.query.pageSize) : 50;
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const [orders, overrides, startedAt, book] = await Promise.all([
      prisma.marketplaceOrder.findMany({
        where: filters(req.query),
        include: { items: { orderBy: { id: "asc" }, include: { variant: { select: { sku: true, variationName: true, product: { select: { name: true } } } } } } },
      }),
      commissionOverrides(),
      costingStartedAt(),
      loadRateBook(),
    ]);
    const placed = (o) => (o.orderedAt ?? o.createdAt).getTime();
    orders.sort((a, b) => placed(b) - placed(a) || b.id - a.id);
    const costs = await marketplaceCosts(orders.map((o) => o.id));
    const ctx = { costs, overrides, startedAt, ratesFor: (o) => forFees(book.on(o.platform, orderDay(o))) };

    const summary = { orders: orders.length, sold: 0, revenue: 0, cost: 0, fees: 0, feesEstimated: 0, profit: 0, notCosted: 0, missingCost: 0, unmatched: 0, ratesMissing: 0 };
    const money = new Map();
    for (const o of orders) {
      const m = orderMoney(o, ctx);
      money.set(o.id, m);
      if (m.unmatched.length) summary.unmatched++;
      if (o.status === "unpaid") continue;
      if (m.revenue > 0) summary.sold++;
      summary.revenue += m.revenue;
      summary.fees += m.fees.total;
      if (m.fees.source === "estimate" || m.fees.provisional) summary.feesEstimated += m.fees.total;
      if (m.fees.ratesMissing) summary.ratesMissing++;
      if (m.cost == null) summary.notCosted += m.revenue > 0 ? 1 : 0;
      else summary.cost += m.cost;
      if (m.costNote === "no cost" || m.costNote === "unknown SKU") summary.missingCost++;
    }
    for (const k of ["revenue", "cost", "fees", "feesEstimated"]) summary[k] = round2(summary[k]);
    summary.profit = round2(summary.revenue - summary.cost - summary.fees);
    summary.margin = summary.revenue > 0 ? round2((summary.profit / summary.revenue) * 100) : null;

    const pageRows = orders.slice((page - 1) * pageSize, page * pageSize);
    res.json({
      costingStartedAt: startedAt,
      page,
      pageSize,
      total: orders.length,
      summary,
      orders: pageRows.map((o) => {
        const m = money.get(o.id);
        return {
          id: o.id,
          platform: o.platform,
          orderNo: o.orderNo,
          status: o.status,
          platformStatus: o.platformStatus,
          orderedAt: o.orderedAt ?? o.createdAt,
          buyerName: o.buyerName,
          total: num(o.total),
          payout: num(o.payout),
          paidOutAt: o.paidOutAt,
          items: o.items.map((i) => ({
            sku: i.sku,
            name: i.name,
            qty: i.qty,
            packQty: i.packQty,
            unitPrice: num(i.unitPrice),
            noStock: i.noStock,
            variantId: i.variantId,
            product: i.variant ? `${i.variant.product.name}${i.variant.variationName ? ` — ${i.variant.variationName}` : ""}` : null,
          })),
          ...m,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

/** The default rates the estimates use, for the page to show next to the fee rates sheet. */
adminMarketplaceRouter.get("/fee-rates", async (_req, res, next) => {
  try {
    const [count, book] = await Promise.all([prisma.variantFeeRate.groupBy({ by: ["platform"], _count: { _all: true } }), loadRateBook()]);
    res.json({
      // The rates in effect today (the dated versions, else Settings), in fees.js's shape.
      defaults: Object.fromEntries(PLATFORMS.map((p) => [p, forFees(book.on(p, todayMY()))])),
      ownRates: Object.fromEntries(PLATFORMS.map((p) => [p, count.find((c) => c.platform === p)?._count._all ?? 0])),
      parts: FEE_PARTS,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Income report upload. The file is sent as the raw body each time (inspect, preview, apply), with the
// platform in the query and the column mapping as URI-encoded JSON in the X-Report-Config header.

const rawFile = express.raw({ type: () => true, limit: "30mb" });

function reportRequest(req) {
  if (!PLATFORMS.includes(req.query.platform)) throw new ReportError("Pick the platform the report is from");
  if (!req.body?.length) throw new ReportError("No file received");
  const fileName = decodeURIComponent(String(req.get("X-File-Name") ?? "")).slice(0, 255);
  let config = null;
  const header = req.get("X-Report-Config");
  if (header) {
    try {
      config = JSON.parse(decodeURIComponent(header));
    } catch {
      throw new ReportError("The column mapping couldn't be read");
    }
  }
  return { platform: req.query.platform, fileName, config };
}

function reportRoute(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof ReportError) res.status(400).json({ error: err.message });
      else next(err);
    }
  };
}

adminMarketplaceRouter.post(
  "/reports/inspect",
  rawFile,
  reportRoute(async (req, res) => {
    const { platform, fileName } = reportRequest(req);
    const tables = await readTables(req.body, fileName);
    const headerRow = req.query.headerRow == null || req.query.headerRow === "" ? undefined : Number(req.query.headerRow);
    const preset = await prisma.feeReportPreset.findUnique({ where: { platform } });
    res.json({ ...inspect(tables, { sheet: req.query.sheet, headerRow }), preset: preset?.config ?? null, categories: CATEGORIES });
  }),
);

adminMarketplaceRouter.post(
  "/reports/preview",
  rawFile,
  reportRoute(async (req, res) => {
    const { platform, fileName, config } = reportRequest(req);
    const plan = await planReport(await readTables(req.body, fileName), platform, parseConfig(config));
    res.json(previewOrders(plan));
  }),
);

adminMarketplaceRouter.post(
  "/reports/apply",
  rawFile,
  reportRoute(async (req, res) => {
    const { platform, fileName, config: raw } = reportRequest(req);
    const config = parseConfig(raw);
    const plan = await planReport(await readTables(req.body, fileName), platform, config);
    if (!plan.counts.matched) throw new ReportError("None of the orders in this file are on the site yet. Push them first, then upload the report again.");
    const updated = await applyReport(platform, fileName, config, plan);
    res.json({ applied: true, updated, ...previewOrders(plan) });
  }),
);

adminMarketplaceRouter.get(
  "/reports/history",
  reportRoute(async (_req, res) => {
    const rows = await prisma.feeReportImport.findMany({ orderBy: { id: "desc" }, take: 20 });
    res.json(rows.map((r) => ({ ...r, feesTotal: num(r.feesTotal), payoutTotal: num(r.payoutTotal) })));
  }),
);

// ---------------------------------------------------------------------------
// Fee rates sheet: one row per product variant, a commission % column per platform. Blank means the
// platform default from Settings. Upload previews first; ?apply=1 saves.

const SHEET = "Fee rates";
const RATE_COLUMNS = { shopee: "Shopee commission %", lazada: "Lazada commission %", tiktok: "TikTok commission %" };

async function sheetRows() {
  const [variants, rates] = await Promise.all([
    prisma.productVariant.findMany({
      select: { id: true, sku: true, variationName: true, product: { select: { name: true, productType: true } } },
      orderBy: [{ productId: "asc" }, { id: "asc" }],
    }),
    prisma.variantFeeRate.findMany(),
  ]);
  const own = new Map(rates.map((r) => [`${r.variantId}|${r.platform}`, Number(r.commissionPct)]));
  return variants.map((v) => ({
    variantId: v.id,
    sku: v.sku,
    name: `${v.product.name}${v.variationName ? ` — ${v.variationName}` : ""}`,
    rates: Object.fromEntries(PLATFORMS.map((p) => [p, own.get(`${v.id}|${p}`) ?? null])),
  }));
}

adminMarketplaceRouter.get("/fee-rates/export", async (_req, res, next) => {
  try {
    const rows = await sheetRows();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(SHEET, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = [
      { header: "SKU", key: "sku", width: 22 },
      { header: "Product", key: "name", width: 50 },
      ...PLATFORMS.map((p) => ({ header: RATE_COLUMNS[p], key: p, width: 20 })),
    ];
    for (const r of rows) ws.addRow({ sku: r.sku, name: r.name, ...r.rates });
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    for (const p of PLATFORMS) ws.getColumn(p).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF7E0" } };
    const date = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="wyr-fee-rates-${date}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

function cellValue(cell) {
  const v = cell.value;
  if (v == null) return "";
  if (typeof v === "object") {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return v.result == null || typeof v.result === "object" ? "" : String(v.result);
    if ("text" in v) return String(v.text ?? "");
    return "";
  }
  return String(v);
}

/** "11.5", "11.5%" or a sheet's fraction 0.115 formatted as a percentage cell. */
function percentCell(cell) {
  const raw = cellValue(cell).trim();
  if (!raw) return null;
  const n = Number(raw.replace(/%$/, "").trim());
  if (!Number.isFinite(n)) return NaN;
  const isFraction = typeof cell.value === "number" && /%/.test(cell.numFmt ?? "");
  return Math.round((isFraction ? n * 100 : n) * 100) / 100;
}

async function planRates(buffer) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    return { fatal: "This isn't an Excel (.xlsx) file. In Google Sheets use File › Download › Microsoft Excel, then upload that." };
  }
  const ws = wb.getWorksheet(SHEET) ?? wb.worksheets[0];
  if (!ws) return { fatal: "The file has no sheets." };
  const col = {};
  ws.getRow(1).eachCell((cell, n) => {
    const h = cellValue(cell).trim().toLowerCase();
    if (h === "sku") col.sku = n;
    for (const p of PLATFORMS) if (h === RATE_COLUMNS[p].toLowerCase() || h === p || h === `${p} %` || h === `${p} commission`) col[p] = n;
  });
  const platforms = PLATFORMS.filter((p) => col[p] != null);
  if (col.sku == null || !platforms.length) return { fatal: `The first row needs a "SKU" column and at least one of: ${Object.values(RATE_COLUMNS).join(", ")}.` };

  const rows = await sheetRows();
  const bySku = new Map(rows.map((r) => [r.sku.toLowerCase(), r]));
  const errors = [];
  const changes = [];
  const seen = new Map();
  ws.eachRow((row, rowNo) => {
    if (rowNo === 1) return;
    const sku = cellValue(row.getCell(col.sku)).trim();
    if (!sku) return;
    const at = (message) => errors.push({ row: rowNo, sku, message });
    const item = bySku.get(sku.toLowerCase());
    if (!item) return at("No product has this SKU");
    if (seen.has(item.variantId)) return at(`Same SKU as row ${seen.get(item.variantId)}`);
    seen.set(item.variantId, rowNo);
    for (const p of platforms) {
      const value = percentCell(row.getCell(col[p]));
      if (Number.isNaN(value) || (value != null && (value < 0 || value > 100))) return at(`${RATE_COLUMNS[p]} must be a percentage from 0 to 100, or blank for the default`);
      if (value !== item.rates[p]) changes.push({ variantId: item.variantId, sku: item.sku, name: item.name, platform: p, from: item.rates[p], to: value });
    }
  });
  return { errors, changes, platforms };
}

adminMarketplaceRouter.post("/fee-rates/import", express.raw({ type: () => true, limit: "20mb" }), async (req, res, next) => {
  try {
    if (!req.body?.length) {
      res.status(400).json({ error: "No file received" });
      return;
    }
    const plan = await planRates(req.body);
    if (plan.fatal) {
      res.status(400).json({ error: plan.fatal });
      return;
    }
    const apply = req.query.apply === "1";
    if (apply && plan.errors.length) {
      res.status(400).json({ error: "Fix the problems in the sheet first; nothing was saved.", ...plan, errorCount: plan.errors.length });
      return;
    }
    if (apply && plan.changes.length) {
      await prisma.$transaction(
        async (tx) => {
          for (const c of plan.changes) {
            const key = { variantId_platform: { variantId: c.variantId, platform: c.platform } };
            if (c.to == null) await tx.variantFeeRate.deleteMany({ where: { variantId: c.variantId, platform: c.platform } });
            else await tx.variantFeeRate.upsert({ where: key, create: { variantId: c.variantId, platform: c.platform, commissionPct: c.to }, update: { commissionPct: c.to } });
          }
        },
        { timeout: 120_000 },
      );
    }
    res.json({ applied: apply, ...plan, errors: plan.errors.slice(0, 200), errorCount: plan.errors.length });
  } catch (err) {
    next(err);
  }
});
