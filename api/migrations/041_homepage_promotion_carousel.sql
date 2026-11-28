-- Existing installations: apply once through the migration runner.
-- Promotional limits affect automatic slides only; saved slides stay independent.
ALTER TABLE flash_sale_banner_settings
    ADD COLUMN include_promotion_items TINYINT(1) NOT NULL DEFAULT 1,
    ADD COLUMN promotion_items_limit INT NOT NULL DEFAULT 5,
    ADD COLUMN flash_sale_enabled TINYINT(1) NOT NULL DEFAULT 1;
