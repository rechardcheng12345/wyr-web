-- New products from BigSeller (POST /api/sync/products): a SKU the site doesn't have is created hidden and
-- flagged here until the owner sets it up (price, photos, description) or dismisses it.
ALTER TABLE `products`
  ADD COLUMN `needs_setup` BOOLEAN NOT NULL DEFAULT false;
