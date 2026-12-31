/** 15 -> "3pm", 0 -> "midnight", 12 -> "12 noon". */
export function hourText(h) {
  if (h === 0) return "midnight";
  if (h === 12) return "12 noon";
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

export const dayRangeText = ([min, max]) => (min === max ? `${min} working day${min === 1 ? "" : "s"}` : `${min} to ${max} working days`);
