// Business settings that are the same in every environment. Change them here, not in .env.
// Values that differ per environment or are secret (PORT, DB_*, PUBLIC_BASE_URL, PAYMENT_MODE,
// TOYYIBPAY_*) stay in server/.env / environment variables.

/** Browser origins allowed to call the API cross-origin (only the Vite dev server; production is same-origin). */
export const CORS_ORIGINS = ["http://localhost:5173"];

/** Flat shipping in RM: Peninsular Malaysia, and East Malaysia (Sabah, Sarawak, Labuan). */
export const SHIPPING_FLAT_WM_RM = 6.9;
export const SHIPPING_FLAT_EM_RM = 6.9;

/** How long an unpaid order holds its stock, in minutes. */
export const ORDER_HOLD_MINUTES = 30;

/** From this many pieces the product page also offers a bulk / business quote over WhatsApp. */
export const BULK_QUOTE_MIN_QTY = 50;

/** WhatsApp number for "Bulk / business quote" links: digits with country code, no + or spaces. */
export const WHATSAPP_NUMBER = "60125978873";

/** Google Analytics 4 Measurement ID (property "WYR Gadget"); empty turns tracking off. */
export const GA_MEASUREMENT_ID = "G-WR11J67WQD";

/** WYR's Shopee shop, linked from the public site's header, footer and contact page. */
export const SHOPEE_SHOP_URL = "https://shopee.com.my/shop/147356782";

/** ToyyibPay payment channel: "0" = FPX only, "1" = card only, "2" = both (card must be enabled on the account). */
export const TOYYIBPAY_PAYMENT_CHANNEL = "0";

export const TOYYIBPAY_DUITNOW_QR = "0";

export const MIN_ORDER_SUBTOTAL_RM = 0;

export const FREE_SHIPPING_THRESHOLD_RM = 50;

export const LOW_PRICE_THRESHOLD_RM = 3;
export const LOW_PRICE_MIN_QTY = 3;

export const STOCK_SAFETY_BUFFER = 0;

export const WELCOME_VOUCHER_CODE = "WELCOME5";

/** Company details and wording on quotations, invoices and delivery orders (editable on the admin Static page). */
export const COMPANY_NAME = "WYR Technology";
export const COMPANY_ADDRESS = "5-17 Setapak Green Condominium\nJalan Semarak Api off Jalan Gombak\n53000, Setapak,";
export const COMPANY_PHONE = "+60125978873";
export const COMPANY_EMAIL = "alancheng8873@gmail.com";
export const BANK_INFO = "Maybank 512866195920";
export const DOCUMENT_PREPARED_BY = "Alan Cheng";
export const QUOTATION_VALID_DAYS = 30;
export const QUOTATION_TERMS =
  "All prices quoted are valid for 30 days from the date stated on the quotation.\nIf you have any questions concerning this quotation, please contact us by email or by phone.";
export const INVOICE_FOOTER = "This is a computer-generated invoice. No signature is required.";

/** Store policies shown on the website (Shipping, Returns & refunds, Contact) and told to Google. */
export const PUBLIC_ADDRESS = "Setapak, 53000 Kuala Lumpur, Malaysia";
export const BUSINESS_HOURS = "Monday to Friday, 9am to 6pm";
/** Orders paid before this hour (Malaysia time) on a working day ship the same day. */
export const DISPATCH_CUTOFF_HOUR = 15;
/** Courier time after dispatch, in working days ("min-max"). */
export const DELIVERY_WEST_DAYS = "2-4";
export const DELIVERY_EAST_DAYS = "3-7";
export const COURIERS = "";
/** Days after delivery to report a defective, damaged or wrong item. */
export const RETURN_DAYS = 7;
/** Working days to refund once a return is approved. */
export const REFUND_DAYS = 7;

export const SYNC_STALE_HOURS = 24;

/**
 * The MetaTrader robots and indicators: sold on their own page, kept out of the home page and the NFC/RFID
 * catalogue. Mirrored in client/src/lib/trading.js.
 */
export const TRADING_CATEGORY = "trading-ea-indicators";
export const TRADING_PATH = "/trading-tools";
/** Prisma filter for everything else. Spelled out because SQL's "not equal" also drops products without a category. */
export const NOT_TRADING = { OR: [{ categoryId: null }, { category: { slug: null } }, { category: { slug: { not: TRADING_CATEGORY } } }] };

/** Payment gateway charge on each paid website order, for the P&L: percent of the total plus a fixed RM. */
export const GATEWAY_FEE_PCT = 0;
export const GATEWAY_FEE_PER_ORDER = 0;

/**
 * Marketplace fee estimates, used for orders whose real fees haven't been sent or uploaded yet
 * (src/fees.js, dated versions in src/fee-rates.js). Percentages of the selling price: 0 until the owner
 * fills them in from his fee sheet; a product's own commission rate (fee rates sheet) beats the default.
 * perOrder is the RM 1 fulfillment cost the owner pays on every order, on all three platforms.
 */
export const FULFILLMENT_FEE_PER_ORDER = 1;
export const MARKETPLACE_FEE_DEFAULTS = {
  shopee: { commission: 0, transaction: 0, service: 0, promotion: 0, perOrder: FULFILLMENT_FEE_PER_ORDER },
  lazada: { commission: 0, transaction: 0, service: 0, promotion: 0, perOrder: FULFILLMENT_FEE_PER_ORDER },
  tiktok: { commission: 0, transaction: 0, service: 0, promotion: 0, perOrder: FULFILLMENT_FEE_PER_ORDER },
};
