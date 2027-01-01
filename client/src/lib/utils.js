import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const amount = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// "RM 1,234.50" with a non-breaking space. Written out because Node and the browser may word the
// ringgit currency style differently, and a server-rendered page must match the browser's exactly.
export function formatPrice(value) {
  if (value == null) return "—";
  return `${value < 0 ? "-" : ""}RM\u00a0${amount.format(Math.abs(value))}`;
}

export function formatPriceRange(min, max) {
  if (min == null) return "—";
  return max != null && max > min ? `${formatPrice(min)} – ${formatPrice(max)}` : formatPrice(min);
}

/** How many were sold, without the word: 950 -> "950", 1250 -> "1.2k+". */
export function soldCount(n) {
  if (n < 1000) return String(n);
  const k = Math.floor(n / 100) / 10;
  return `${k >= 100 ? Math.floor(k) : k}k+`;
}
