CREATE TABLE IF NOT EXISTS pos_shifts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  cashier_id INT NOT NULL,
  opened_at DATETIME NOT NULL,
  opening_cash DECIMAL(12,2) NOT NULL DEFAULT 0,
  closed_at DATETIME DEFAULT NULL,
  closing_cash DECIMAL(12,2) DEFAULT NULL,
  status ENUM('open','closed') NOT NULL DEFAULT 'open',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_cashier_status (cashier_id,status),
  INDEX idx_opened_at (opened_at),
  FOREIGN KEY (cashier_id) REFERENCES users(id) ON DELETE CASCADE
);
