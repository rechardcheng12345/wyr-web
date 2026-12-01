-- AlterTable
ALTER TABLE `marketplace_orders` ADD COLUMN `fee_commission` DECIMAL(10, 2) NULL,
    ADD COLUMN `fee_transaction` DECIMAL(10, 2) NULL,
    ADD COLUMN `fee_service` DECIMAL(10, 2) NULL,
    ADD COLUMN `fee_affiliate` DECIMAL(10, 2) NULL,
    ADD COLUMN `fee_shipping` DECIMAL(10, 2) NULL,
    ADD COLUMN `seller_voucher` DECIMAL(10, 2) NULL,
    ADD COLUMN `fee_other` DECIMAL(10, 2) NULL,
    ADD COLUMN `payout` DECIMAL(10, 2) NULL,
    ADD COLUMN `paid_out_at` TIMESTAMP(0) NULL,
    ADD COLUMN `fees_source` VARCHAR(20) NULL;
