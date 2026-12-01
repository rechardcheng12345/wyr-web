-- "delivered": the buyer has the parcel but hasn't confirmed receipt (Shopee TO_CONFIRM_RECEIVE). It counts
-- as sold like shipped, but isn't completed (settled). Before this, "delivered" was saved as completed;
-- those orders stay completed until the next push of them sets the right status.
ALTER TABLE `marketplace_orders` MODIFY `status` ENUM('unpaid', 'paid', 'shipped', 'delivered', 'completed', 'cancelled', 'returned') NOT NULL;

-- The status exactly as the platform sent it, e.g. TO_CONFIRM_RECEIVE or IN_CANCEL.
ALTER TABLE `marketplace_orders` ADD COLUMN `platform_status` VARCHAR(40) NULL;
