import { adminRequest } from "./http";

const API_BASE = import.meta.env.VITE_API_URL ?? "";

/** params: { platform, status, q, from, to, problem, page, pageSize } (blank ones are left out). */
export function listMarketplaceOrders(params) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null));
  return adminRequest(`/api/admin/marketplace/orders?${qs}`);
}

export function getFeeRates() {
  return adminRequest("/api/admin/marketplace/fee-rates");
}

export async function downloadFeeSheet() {
  const res = await fetch(`${API_BASE}/api/admin/marketplace/fee-rates/export`, { credentials: "include" });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "wyr-fee-rates.xlsx";
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Income report upload. step: "inspect" (columns and the saved mapping), "preview" or "apply".
 * opts: { sheet, headerRow } for inspect; config (the column mapping) for preview and apply.
 */
export async function sendFeeReport(step, platform, file, { config, sheet, headerRow } = {}) {
  const qs = new URLSearchParams({ platform, ...(sheet != null && { sheet }), ...(headerRow != null && { headerRow: String(headerRow) }) });
  const res = await fetch(`${API_BASE}/api/admin/marketplace/reports/${step}?${qs}`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name),
      ...(config && { "X-Report-Config": encodeURIComponent(JSON.stringify(config)) }),
    },
    body: file,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Upload failed (${res.status})`);
  return data;
}

export function listReportImports() {
  return adminRequest("/api/admin/marketplace/reports/history");
}

/** Uploads a filled-in fee rates sheet. apply=false only previews; apply=true saves. */
export async function importFeeSheet(file, apply) {
  const res = await fetch(`${API_BASE}/api/admin/marketplace/fee-rates/import${apply ? "?apply=1" : ""}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok && !data?.errors) throw new Error(data?.error ?? `Upload failed (${res.status})`);
  return data;
}
