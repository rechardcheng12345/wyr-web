import { adminRequest } from "./http";

export function listPurchaseOrders() {
  return adminRequest("/api/admin/purchasing");
}

/** { rate, rateDate, source, status }: MYR per 1 unit of currency on a day, to prefill the rate (server/src/fx.js). */
export function getFxRate(currency, date) {
  return adminRequest(`/api/admin/purchasing/fx-rate?${new URLSearchParams({ currency, date })}`);
}

/** Records a paid purchase (or saves edits to one with nothing received). body.receive receives it all at once. */
export function savePurchaseOrder(po) {
  return po.id
    ? adminRequest(`/api/admin/purchasing/${po.id}`, { method: "PUT", body: po })
    : adminRequest("/api/admin/purchasing", { method: "POST", body: po });
}

/** body: { receivedOn, lines: [{ lineId, qty }], costs: [{ label, amount }], note } */
export function receiveGoods(id, body) {
  return adminRequest(`/api/admin/purchasing/${id}/receipts`, { method: "POST", body });
}

export function undoReceipt(id, receiptId) {
  return adminRequest(`/api/admin/purchasing/${id}/receipts/${receiptId}`, { method: "DELETE" });
}

export function cancelPurchaseOrder(id) {
  return adminRequest(`/api/admin/purchasing/${id}/cancel`, { method: "POST" });
}

export function deletePurchaseOrder(id) {
  return adminRequest(`/api/admin/purchasing/${id}`, { method: "DELETE" });
}
