-- Defense in depth: the database itself refuses impossible values,
-- even if a future code path bypasses the service-level checks.
ALTER TABLE "ProductVariant"
  ADD CONSTRAINT "ProductVariant_stock_non_negative" CHECK ("stock" >= 0),
  ADD CONSTRAINT "ProductVariant_price_positive" CHECK ("price" > 0),
  ADD CONSTRAINT "ProductVariant_size_positive" CHECK ("sizeMl" > 0);

ALTER TABLE "CartItem"
  ADD CONSTRAINT "CartItem_quantity_positive" CHECK ("quantity" > 0);

ALTER TABLE "OrderItem"
  ADD CONSTRAINT "OrderItem_quantity_positive" CHECK ("quantity" > 0),
  ADD CONSTRAINT "OrderItem_unit_price_non_negative" CHECK ("unitPrice" >= 0),
  ADD CONSTRAINT "OrderItem_line_total_consistent" CHECK ("lineTotal" = "unitPrice" * "quantity");

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_total_non_negative" CHECK ("totalAmount" >= 0);
