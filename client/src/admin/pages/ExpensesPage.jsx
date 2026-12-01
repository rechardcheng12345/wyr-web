import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormField } from "../components/FormField";
import { Modal } from "../components/Modal";
import { PageHeader } from "../components/PageHeader";
import { formatDate, formatRM } from "../format";
import { periodLabel, periodOf, shift, todayISO } from "../periods";
import { deleteExpense, listExpenses, saveExpense } from "../services/pnlService";

// Costs outside cost of goods, for the Profit & Loss: ads, packaging, courier bills, salaries, rent…

export function ExpensesPage() {
  const [period, setPeriod] = useState(() => periodOf("month"));
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await listExpenses(period.from, period.to));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }, [period]);

  useEffect(() => {
    load();
  }, [load]);

  async function remove(e) {
    if (!window.confirm(`Delete ${e.category} ${formatRM(e.amount)} on ${formatDate(e.date)}?`)) return;
    try {
      await deleteExpense(e.id);
      setNotice("Expense deleted.");
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <PageHeader
        title="Expenses"
        description="Costs that aren't stock: advertising, packaging, courier bills, salaries, rent, software. They come off profit in the Profit & Loss report."
        actions={
          <Button onClick={() => setEditing({ date: period.from <= todayISO() && todayISO() <= period.to ? todayISO() : period.from })}>
            <Plus />
            Add expense
          </Button>
        }
      />

      <div className="mb-6 flex items-center gap-1">
        <Button variant="outline" size="icon" onClick={() => setPeriod((p) => shift(p, -1))} aria-label="Previous month">
          <ChevronLeft />
        </Button>
        <span className="min-w-40 text-center font-semibold">{periodLabel(period)}</span>
        <Button variant="outline" size="icon" onClick={() => setPeriod((p) => shift(p, 1))} aria-label="Next month">
          <ChevronRight />
        </Button>
      </div>

      {notice && (
        <p role="status" className="mb-4 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {notice}
        </p>
      )}
      {error && <p className="text-destructive mb-4 rounded-md bg-red-50 px-3 py-2 text-sm">{error}</p>}

      {data && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-muted-foreground text-left text-xs font-semibold tracking-wide uppercase">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Note</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.expenses.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-muted-foreground px-4 py-10 text-center">
                        No expenses in {periodLabel(period)}.
                      </td>
                    </tr>
                  )}
                  {data.expenses.map((e) => (
                    <tr key={e.id}>
                      <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(e.date)}</td>
                      <td className="px-4 py-2.5">{e.category}</td>
                      <td className="text-muted-foreground px-4 py-2.5">{e.note}</td>
                      <td className="px-4 py-2.5 text-right font-medium tabular-nums">{formatRM(e.amount)}</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <Button variant="ghost" size="icon" onClick={() => setEditing(e)} aria-label="Edit" title="Edit">
                          <Pencil />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => remove(e)} aria-label="Delete" title="Delete" className="text-red-600 hover:bg-red-50 hover:text-red-700">
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <p className="text-muted-foreground text-sm font-medium">Total for {periodLabel(period)}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{formatRM(data.total)}</p>
              <ul className="mt-4 divide-y text-sm">
                {data.byCategory.map((c) => (
                  <li key={c.category} className="flex justify-between py-1.5">
                    <span>{c.category}</span>
                    <span className="tabular-nums">{formatRM(c.amount)}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      )}

      {editing && (
        <ExpenseForm
          expense={editing}
          categories={data?.categories ?? []}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            setNotice(`${editing.id ? "Saved" : "Added"} ${saved.category} ${formatRM(saved.amount)} on ${formatDate(saved.date)}.`);
            load();
          }}
        />
      )}
    </>
  );
}

function ExpenseForm({ expense, categories, onClose, onSaved }) {
  const [form, setForm] = useState({ date: expense.date ?? todayISO(), category: expense.category ?? "", amount: expense.amount != null ? String(expense.amount) : "", note: expense.note ?? "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError("");
    try {
      onSaved(await saveExpense({ id: expense.id, ...form, amount: form.amount === "" ? "" : Number(form.amount) }));
    } catch (err) {
      setErrors(err.body?.fields ?? {});
      setFormError(err.message);
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={expense.id ? "Edit expense" : "Add expense"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="expense-form" disabled={saving}>
            {expense.id ? "Save" : "Add"}
          </Button>
        </>
      }
    >
      <form id="expense-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
        <FormField label="Date" htmlFor="date" error={errors.date}>
          <Input id="date" type="date" value={form.date} onChange={set("date")} />
        </FormField>
        <FormField label="Amount (RM)" htmlFor="amount" error={errors.amount}>
          <Input id="amount" type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={set("amount")} />
        </FormField>
        <FormField label="Category" htmlFor="category" error={errors.category} className="sm:col-span-2">
          <Input id="category" list="expense-categories" value={form.category} onChange={set("category")} placeholder="e.g. Advertising" />
          <datalist id="expense-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </FormField>
        <FormField label="Note (optional)" htmlFor="note" className="sm:col-span-2">
          <Input id="note" value={form.note} onChange={set("note")} placeholder="e.g. Shopee ads, November" />
        </FormField>
        {formError && <p className="text-destructive text-sm sm:col-span-2">{formError}</p>}
      </form>
    </Modal>
  );
}
