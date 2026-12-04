import { Router } from "express";
import { requireAdmin } from "../auth.js";
import { snapshotSettingsRates, versionSettingsChange } from "../fee-rates.js";
import { describeSettings, saveSettings } from "../settings.js";

export const adminSettingsRouter = Router();
adminSettingsRouter.use(requireAdmin);

adminSettingsRouter.get("/", (_req, res) => {
  res.json(describeSettings());
});

adminSettingsRouter.put("/", async (req, res) => {
  const before = snapshotSettingsRates();
  const result = await saveSettings(req.body?.values);
  if (result.errors) {
    res.status(400).json({ error: "Please fix the highlighted fields", fields: result.errors });
    return;
  }
  // A marketplace fee rate changed here applies from today: keep it in the rate history (src/fee-rates.js)
  // so older orders' estimates stay on the rates of their day.
  try {
    await versionSettingsChange(before);
  } catch (err) {
    console.error("[settings] couldn't record the fee rate change:", err.message);
  }
  res.json(describeSettings());
});
