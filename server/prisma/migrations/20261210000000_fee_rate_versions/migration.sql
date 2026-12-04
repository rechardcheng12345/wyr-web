-- Platform promotion / campaign / voucher-programme charges on an order.
ALTER TABLE `marketplace_orders` ADD COLUMN `fee_promotion` DECIMAL(10, 2) NULL;

-- CreateTable: dated default fee rates per platform, for estimated fees.
CREATE TABLE `fee_rate_versions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `platform` ENUM('shopee', 'lazada', 'tiktok') NOT NULL,
    `effective_from` DATE NOT NULL,
    `commission_pct` DECIMAL(5, 2) NOT NULL,
    `transaction_pct` DECIMAL(5, 2) NOT NULL,
    `service_pct` DECIMAL(5, 2) NOT NULL,
    `promotion_pct` DECIMAL(5, 2) NOT NULL,
    `per_order` DECIMAL(10, 2) NOT NULL,
    `source` VARCHAR(20) NOT NULL,
    `note` VARCHAR(255) NULL,
    `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `fee_rate_versions_platform_effective_from_id_idx`(`platform`, `effective_from`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
