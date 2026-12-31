import { storeInfo } from "./merchant.js";
import { bulkQuote } from "./pricing.js";
import { getSetting } from "./settings.js";
import { shippingSummary } from "./shipping.js";
import { welcomeVoucher } from "./vouchers.js";

/** Site-wide details every public page needs: GET /api/site, and the server-rendered pages (seo.js). */
export async function siteInfo() {
  const { whatsappNumber, minQty } = bulkQuote();
  const shipping = shippingSummary();
  return {
    whatsappNumber,
    bulkQuoteMinQty: minQty,
    shopeeUrl: getSetting("shopeeUrl") || null,
    shipping: { westRm: shipping.westCents / 100, eastRm: shipping.eastCents / 100, freeThresholdRm: shipping.freeThresholdCents == null ? null : shipping.freeThresholdCents / 100 },
    minOrderSubtotalRm: getSetting("min_order_subtotal"),
    lowPriceMinQty: getSetting("low_price_min_qty"),
    welcomeVoucher: await welcomeVoucher(),
    ...storeInfo(),
  };
}
