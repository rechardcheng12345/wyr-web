-- No-stock marketplace SKUs (a cloning service, a review package): mapped, but to no product.
ALTER TABLE `platform_skus` DROP FOREIGN KEY `platform_skus_variant_id_fkey`;
ALTER TABLE `platform_skus` MODIFY `variant_id` INTEGER NULL,
    ADD COLUMN `no_stock` BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE `platform_skus` ADD CONSTRAINT `platform_skus_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `marketplace_order_items` ADD COLUMN `no_stock` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `variant_fee_rates` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `variant_id` INTEGER NOT NULL,
    `platform` ENUM('shopee', 'lazada', 'tiktok') NOT NULL,
    `commission_pct` DECIMAL(5, 2) NOT NULL,
    `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `variant_fee_rates_variant_id_platform_key`(`variant_id`, `platform`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `variant_fee_rates` ADD CONSTRAINT `variant_fee_rates_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
