CREATE TABLE IF NOT EXISTS pos_ledger (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  cashier_id INT NOT NULL,
  shift_id BIGINT NULL,
  order_id BIGINT NULL,
  transaction_type ENUM('sale','refund','void','cash_in','cash_out') NOT NULL,
  payment_method VARCHAR(40) NULL,
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  reference_key VARCHAR(120) NULL,
  note VARCHAR(500) NULL,
  metadata JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pos_ledger_reference (reference_key),
  INDEX idx_pos_ledger_shift (shift_id, created_at),
  INDEX idx_pos_ledger_order (order_id, created_at),
  INDEX idx_pos_ledger_cashier (cashier_id, created_at),
  CONSTRAINT fk_pos_ledger_cashier FOREIGN KEY (cashier_id) REFERENCES users(id) ON DELETE CASCADE
);
