import { Router } from "express";
import { requireAdmin } from "../auth.js";
import { buildSales, isDate } from "../pnl.js";

// Sales Performance: revenue across the website, Shopee, Lazada, TikTok and B2B invoices (src/pnl.js).

export const adminSalesRouter = Router();
adminSalesRouter.use(requireAdmin);

const MAX_DAYS = 366;

adminSalesRouter.get("/", async (req, res, next) => {
  try {
    const { from, to } = req.query;
    if (!isDate(from) || !isDate(to) || from > to) {
      res.status(400).json({ error: "from and to must be dates (YYYY-MM-DD), from ≤ to" });
      return;
    }
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > MAX_DAYS) {
      res.status(400).json({ error: `Pick at most ${MAX_DAYS} days` });
      return;
    }
    res.json(await buildSales(from, to));
  } catch (err) {
    next(err);
  }
});
