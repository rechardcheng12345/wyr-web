import { Router } from "express";
import ExcelJS from "exceljs";
import { requireAdmin } from "../auth.js";
import { buildPnl, isDate } from "../pnl.js";

// Profit & Loss report (src/pnl.js): a period, optionally beside a previous one, and its Excel export.

export const adminPnlRouter = Router();
adminPnlRouter.use(requireAdmin);

const MAX_DAYS = 3 * 366;

function range(from, to) {
  if (!isDate(from) || !isDate(to) || from > to) return "from and to must be dates (YYYY-MM-DD), from ≤ to";
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_DAYS) return "Pick at most three years";
  return null;
}

adminPnlRouter.get("/", async (req, res, next) => {
  try {
    const { from, to, prevFrom, prevTo } = req.query;
    const bad = range(from, to) ?? (prevFrom || prevTo ? range(prevFrom, prevTo) : null);
    if (bad) {
      res.status(400).json({ error: bad });
      return;
    }
    const [current, previous] = await Promise.all([buildPnl(from, to), prevFrom ? buildPnl(prevFrom, prevTo) : null]);
    res.json({ current, previous });
  } catch (err) {
    next(err);
  }
});

const CHANNEL_LABELS = { website: "Website", shopee: "Shopee", lazada: "Lazada", tiktok: "TikTok", b2b: "B2B invoices" };

adminPnlRouter.get("/export", async (req, res, next) => {
  try {
    const { from, to } = req.query;
    const bad = range(from, to);
    if (bad) {
      res.status(400).json({ error: bad });
      return;
    }
    const p = await buildPnl(from, to);
    const s = p.statement;
    const wb = new ExcelJS.Workbook();
    const money = "#,##0.00;[Red]-#,##0.00";

    const sum = wb.addWorksheet("Profit & Loss");
    sum.columns = [
      { header: `Profit & Loss ${from} to ${to}`, key: "line", width: 42 },
      { header: "RM", key: "amount", width: 16, style: { numFmt: money } },
    ];
    const rows = [
      ["Sales: website", s.sales.website],
      ["Sales: Shopee", s.sales.shopee],
      ["Sales: Lazada", s.sales.lazada],
      ["Sales: TikTok", s.sales.tiktok],
      ["Sales: B2B invoices", s.sales.b2b],
      ["Shipping charged (website)", s.shipping],
      ["Total revenue", s.revenue, true],
      ["Cost of goods sold", -s.cogs],
      ["Gross profit", s.grossProfit, true],
      ["Platform fees", -s.platformFees],
      [`  of which estimated`, -s.platformFeesEstimated],
      ["Payment gateway fees", -s.gatewayFees],
      ["Stock adjustments", s.adjustments],
      ...s.expenses.map((e) => [`Expense: ${e.category}`, -e.amount]),
      ["Net profit", s.netProfit, true],
    ];
    for (const [line, amount, bold] of rows) {
      const r = sum.addRow({ line, amount });
      if (bold) r.font = { bold: true };
    }
    sum.addRow({});
    if (!p.fullyCosted) sum.addRow({ line: p.costingStartedAt ? `Cost of goods only covers sales from ${p.costingStartedAt.toISOString().slice(0, 10)}` : "Costing hasn't started: no cost of goods" });
    if (p.warnings.notCosted) sum.addRow({ line: `${p.warnings.notCosted} sales have no cost (not costed)` });
    if (p.warnings.feesEstimated) sum.addRow({ line: `RM ${p.warnings.feesEstimated.toFixed(2)} of platform fees are estimated` });
    if (p.warnings.unpaidInvoices) sum.addRow({ line: `RM ${p.warnings.unpaidInvoices.toFixed(2)} of B2B invoices are unpaid` });
    sum.getRow(1).font = { bold: true };

    const ch = wb.addWorksheet("By channel");
    ch.columns = [
      { header: "Channel", key: "channel", width: 16 },
      { header: "Orders", key: "orders", width: 10 },
      { header: "Revenue", key: "revenue", width: 14, style: { numFmt: money } },
      { header: "Cost of goods", key: "cost", width: 14, style: { numFmt: money } },
      { header: "Fees", key: "fees", width: 14, style: { numFmt: money } },
      { header: "Profit", key: "profit", width: 14, style: { numFmt: money } },
      { header: "Margin %", key: "margin", width: 10 },
    ];
    for (const c of p.channels) ch.addRow({ ...c, channel: CHANNEL_LABELS[c.channel] });
    ch.getRow(1).font = { bold: true };

    const pr = wb.addWorksheet("By product");
    pr.columns = [
      { header: "Product", key: "name", width: 50 },
      { header: "SKU", key: "sku", width: 20 },
      { header: "Pieces", key: "qty", width: 10 },
      { header: "Revenue", key: "revenue", width: 14, style: { numFmt: money } },
      { header: "Cost of goods", key: "cost", width: 14, style: { numFmt: money } },
      { header: "Gross profit", key: "profit", width: 14, style: { numFmt: money } },
      { header: "Margin %", key: "margin", width: 10 },
    ];
    for (const x of p.products) pr.addRow(x);
    pr.getRow(1).font = { bold: true };

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="wyr-profit-loss-${from}-to-${to}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});
