-- Purchases are recorded as paid; there is no draft/ordered step any more. Unreceived draft and
-- ordered purchase orders become "paid" (goods on the way).
ALTER TABLE `purchase_orders` MODIFY `status` ENUM('draft', 'ordered', 'received', 'cancelled', 'paid', 'partly_received') NOT NULL DEFAULT 'paid';
UPDATE `purchase_orders` SET `status` = 'paid' WHERE `status` IN ('draft', 'ordered');
ALTER TABLE `purchase_orders` MODIFY `status` ENUM('paid', 'partly_received', 'received', 'cancelled') NOT NULL DEFAULT 'paid';

-- Currency and the rate paid.
ALTER TABLE `purchase_orders` ADD COLUMN `currency` VARCHAR(3) NOT NULL DEFAULT 'MYR',
    ADD COLUMN `exchange_rate` DECIMAL(12, 6) NOT NULL DEFAULT 1,
    ADD COLUMN `payment_ref` VARCHAR(100) NULL;

-- Lines: price in the purchase's currency, RM cost to 4 decimals. Existing lines were in RM.
ALTER TABLE `purchase_order_lines` ADD COLUMN `unit_price` DECIMAL(12, 4) NOT NULL DEFAULT 0,
    MODIFY `unit_cost` DECIMAL(12, 4) NOT NULL;
UPDATE `purchase_order_lines` SET `unit_price` = `unit_cost`;
ALTER TABLE `purchase_order_lines` ALTER COLUMN `unit_price` DROP DEFAULT;

-- CreateTable
CREATE TABLE `purchase_receipts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `purchase_order_id` INTEGER NOT NULL,
    `received_on` DATE NOT NULL,
    `note` VARCHAR(255) NULL,
    `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `purchase_receipts_purchase_order_id_idx`(`purchase_order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_receipt_lines` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `receipt_id` INTEGER NOT NULL,
    `line_id` INTEGER NOT NULL,
    `qty` INTEGER NOT NULL,
    `landed_unit_cost` DECIMAL(12, 4) NOT NULL,

    INDEX `purchase_receipt_lines_receipt_id_idx`(`receipt_id`),
    INDEX `purchase_receipt_lines_line_id_idx`(`line_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_receipt_costs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `receipt_id` INTEGER NOT NULL,
    `label` VARCHAR(100) NOT NULL,
    `amount` DECIMAL(10, 2) NOT NULL,

    INDEX `purchase_receipt_costs_receipt_id_idx`(`receipt_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `purchase_receipts` ADD CONSTRAINT `purchase_receipts_purchase_order_id_fkey` FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_receipt_lines` ADD CONSTRAINT `purchase_receipt_lines_receipt_id_fkey` FOREIGN KEY (`receipt_id`) REFERENCES `purchase_receipts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_receipt_lines` ADD CONSTRAINT `purchase_receipt_lines_line_id_fkey` FOREIGN KEY (`line_id`) REFERENCES `purchase_order_lines`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_receipt_costs` ADD CONSTRAINT `purchase_receipt_costs_receipt_id_fkey` FOREIGN KEY (`receipt_id`) REFERENCES `purchase_receipts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Purchase orders received before receipts existed get one receipt for everything, at their RM cost,
-- so their history and costs stay on the Costing page.
INSERT INTO `purchase_receipts` (`purchase_order_id`, `received_on`, `note`, `created_at`)
SELECT `id`, DATE(COALESCE(`received_at`, `order_date`)), 'Received before receipts were recorded', COALESCE(`received_at`, `created_at`)
FROM `purchase_orders` WHERE `status` = 'received';

INSERT INTO `purchase_receipt_lines` (`receipt_id`, `line_id`, `qty`, `landed_unit_cost`)
SELECT r.`id`, l.`id`, l.`qty`, l.`unit_cost`
FROM `purchase_receipts` r JOIN `purchase_order_lines` l ON l.`purchase_order_id` = r.`purchase_order_id`;
