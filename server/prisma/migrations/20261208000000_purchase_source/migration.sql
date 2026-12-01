-- Where a purchase was bought: "taobao" (paid in MYR), "1688" (paid in RMB) or "other". Null on purchases
-- recorded before; their currency (MYR, rate 1 unless set) is unchanged.
ALTER TABLE `purchase_orders` ADD COLUMN `source` VARCHAR(20) NULL;
