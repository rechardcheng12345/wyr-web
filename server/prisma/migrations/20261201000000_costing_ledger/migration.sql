-- CreateTable
CREATE TABLE `item_costs` (
    `variant_id` INTEGER NOT NULL,
    `qty` INTEGER NOT NULL DEFAULT 0,
    `avg_cost` DECIMAL(12, 4) NULL,
    `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    PRIMARY KEY (`variant_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cost_movements` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `variant_id` INTEGER NOT NULL,
    `qty` INTEGER NOT NULL,
    `unit_cost` DECIMAL(12, 4) NULL,
    `source` VARCHAR(20) NOT NULL,
    `source_id` INTEGER NULL,
    `qty_after` INTEGER NOT NULL,
    `avg_after` DECIMAL(12, 4) NULL,
    `note` VARCHAR(255) NULL,
    `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `cost_movements_variant_id_id_idx`(`variant_id`, `id`),
    INDEX `cost_movements_source_source_id_idx`(`source`, `source_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `item_costs` ADD CONSTRAINT `item_costs_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cost_movements` ADD CONSTRAINT `cost_movements_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
