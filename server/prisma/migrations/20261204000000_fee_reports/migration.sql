-- CreateTable
CREATE TABLE `fee_report_presets` (
    `platform` ENUM('shopee', 'lazada', 'tiktok') NOT NULL,
    `config` JSON NOT NULL,
    `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    PRIMARY KEY (`platform`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fee_report_imports` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `platform` ENUM('shopee', 'lazada', 'tiktok') NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `orders_updated` INTEGER NOT NULL,
    `not_found` INTEGER NOT NULL,
    `fees_total` DECIMAL(12, 2) NOT NULL,
    `payout_total` DECIMAL(12, 2) NULL,
    `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `fee_report_imports_platform_id_idx`(`platform`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
