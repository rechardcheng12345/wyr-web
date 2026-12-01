import { Router } from "express";
import { requireAdmin } from "../auth.js";
import { prisma } from "../db.js";
import { isDate } from "../pnl.js";

// Expenses for the Profit & Loss report: date, category, amount (RM) and a note.

export const adminExpensesRouter = Router();
adminExpensesRouter.use(requireAdmin);

export const EXPENSE_CATEGORIES = ["Advertising", "Packaging", "Courier", "Salaries", "Rent", "Utilities", "Software", "Bank charges", "Other"];
const round2 = (n) => Math.round(n * 100) / 100;

class InputError extends Error {
  constructor(message, fields = {}, status = 400) {
    super(message);
    this.fields = fields;
    this.status = status;
  }
}

function parse(body) {
  const fields = {};
  const date = isDate(body?.date) ? body.date : null;
  if (!date) fields.date = "Pick a date";
  const category = typeof body?.category === "string" ? body.category.trim().slice(0, 60) : "";
  if (!category) fields.category = "Pick or type a category";
  const amount = body?.amount === "" || body?.amount == null ? NaN : Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount >= 10_000_000) fields.amount = "Enter an amount in RM above 0";
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 255) || null : null;
  if (Object.keys(fields).length) throw new InputError("Please fix the highlighted fields", fields);
  return { date: new Date(`${date}T00:00:00Z`), category, amount: round2(amount), note };
}

const serialize = (e) => ({ id: e.id, date: e.date.toISOString().slice(0, 10), category: e.category, amount: Number(e.amount), note: e.note ?? "" });

function handle(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof InputError) res.status(err.status).json({ error: err.message, fields: err.fields });
      else if (err?.code === "P2025") res.status(404).json({ error: "Expense not found" });
      else next(err);
    }
  };
}

const idOf = (raw) => {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new InputError("Expense not found", {}, 404);
  return id;
};

adminExpensesRouter.get(
  "/",
  handle(async (req, res) => {
    const { from, to } = req.query;
    if (!isDate(from) || !isDate(to) || from > to) throw new InputError("from and to must be dates (YYYY-MM-DD), from ≤ to");
    const [rows, used] = await Promise.all([
      prisma.expense.findMany({ where: { date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } }, orderBy: [{ date: "desc" }, { id: "desc" }] }),
      prisma.expense.findMany({ distinct: ["category"], select: { category: true } }),
    ]);
    const expenses = rows.map(serialize);
    const byCategory = new Map();
    for (const e of expenses) byCategory.set(e.category, round2((byCategory.get(e.category) ?? 0) + e.amount));
    res.json({
      expenses,
      total: round2(expenses.reduce((s, e) => s + e.amount, 0)),
      byCategory: [...byCategory].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
      categories: [...new Set([...EXPENSE_CATEGORIES, ...used.map((u) => u.category)])],
    });
  }),
);

adminExpensesRouter.post(
  "/",
  handle(async (req, res) => {
    res.status(201).json(serialize(await prisma.expense.create({ data: parse(req.body) })));
  }),
);

adminExpensesRouter.put(
  "/:id",
  handle(async (req, res) => {
    res.json(serialize(await prisma.expense.update({ where: { id: idOf(req.params.id) }, data: parse(req.body) })));
  }),
);

adminExpensesRouter.delete(
  "/:id",
  handle(async (req, res) => {
    await prisma.expense.delete({ where: { id: idOf(req.params.id) } });
    res.json({ ok: true });
  }),
);
