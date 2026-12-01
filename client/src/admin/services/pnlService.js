import { adminRequest } from "./http";

const API_BASE = import.meta.env.VITE_API_URL ?? "";

/** { current, previous }: the Profit & Loss for from–to, and for prevFrom–prevTo when given. */
export function getPnl({ from, to, prevFrom, prevTo }) {
  const qs = new URLSearchParams({ from, to, ...(prevFrom && { prevFrom, prevTo }) });
  return adminRequest(`/api/admin/pnl?${qs}`);
}

export async function downloadPnl(from, to) {
  const res = await fetch(`${API_BASE}/api/admin/pnl/export?${new URLSearchParams({ from, to })}`, { credentials: "include" });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "wyr-profit-loss.xlsx";
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function listExpenses(from, to) {
  return adminRequest(`/api/admin/expenses?${new URLSearchParams({ from, to })}`);
}

export function saveExpense(e) {
  return e.id ? adminRequest(`/api/admin/expenses/${e.id}`, { method: "PUT", body: e }) : adminRequest("/api/admin/expenses", { method: "POST", body: e });
}

export function deleteExpense(id) {
  return adminRequest(`/api/admin/expenses/${id}`, { method: "DELETE" });
}
