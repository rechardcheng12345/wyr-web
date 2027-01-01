import { translator } from "@/lib/i18n";

/** 15 -> "3pm", 0 -> "midnight", 12 -> "12 noon"; in Malay "3 petang", "tengah malam", "12 tengah hari". */
export function hourText(h, lang = "en") {
  const t = translator(lang);
  if (h === 0) return t("midnight");
  if (h === 12) return t("12 noon");
  if (lang === "ms") return h < 12 ? `${h} pagi` : `${h - 12} ${h < 14 ? "tengah hari" : h < 19 ? "petang" : "malam"}`;
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

export function dayRangeText([min, max], lang = "en") {
  const t = translator(lang);
  if (min !== max) return t("{min} to {max} working days", { min, max });
  return t(min === 1 ? "{n} working day" : "{n} working days", { n: min });
}
