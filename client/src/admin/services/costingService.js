import { adminRequest } from "./http";

const API_BASE = import.meta.env.VITE_API_URL ?? "";

/** { startedAt, items }: every item with its purchase average, costing quantity, moving average and stock value. */
export function listCostingItems() {
  return adminRequest("/api/admin/costing");
}

export function getItemCosting(variantId) {
  return adminRequest(`/api/admin/costing/${variantId}`);
}

/** Downloads the opening cost sheet, pre-filled with quantities and the costs known so far. */
export async function downloadOpeningSheet() {
  const res = await fetch(`${API_BASE}/api/admin/costing/opening/export`, { credentials: "include" });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "wyr-opening-costs.xlsx";
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Uploads a filled-in cost sheet. apply=false only previews; apply=true saves. */
export async function importOpeningSheet(file, apply) {
  const res = await fetch(`${API_BASE}/api/admin/costing/opening/import${apply ? "?apply=1" : ""}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok && !data?.errors) throw new Error(data?.error ?? `Upload failed (${res.status})`);
  return data;
}
