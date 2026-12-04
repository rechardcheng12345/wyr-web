-- Voiding a paid website order (a test/dummy order) by hand: status "voided" and when it was voided.
-- A voided order counts as no sale anywhere (reports, sold counts, CSV export, invoice, costing).
ALTER TABLE `orders`
  MODIFY `status` ENUM('pending_payment', 'paid', 'sent_to_bigseller', 'shipped', 'completed', 'cancelled', 'refunded', 'voided') NULL DEFAULT 'pending_payment',
  ADD COLUMN `voided_at` TIMESTAMP(0) NULL;
