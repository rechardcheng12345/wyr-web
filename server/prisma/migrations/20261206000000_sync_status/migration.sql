-- Whether pushed fees are final or still estimates.
ALTER TABLE `marketplace_orders` ADD COLUMN `fees_final` BOOLEAN NULL;

-- Fees from an income report are final.
UPDATE `marketplace_orders` SET `fees_final` = true WHERE `fees_source` = 'report';

-- CreateTable
CREATE TABLE `sync_runs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `platform` ENUM('shopee', 'lazada', 'tiktok') NULL,
    `created` INTEGER NOT NULL DEFAULT 0,
    `updated` INTEGER NOT NULL DEFAULT 0,
    `unchanged` INTEGER NOT NULL DEFAULT 0,
    `failed` INTEGER NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `sync_runs_platform_id_idx`(`platform`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
