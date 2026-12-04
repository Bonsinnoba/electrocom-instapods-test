CREATE TABLE IF NOT EXISTS storefront_sessions (
 id CHAR(64) PRIMARY KEY, user_id INT NOT NULL, refresh_hash CHAR(64) NOT NULL UNIQUE,
 created_at DATETIME NOT NULL, expires_at DATETIME NOT NULL, last_activity_at DATETIME NOT NULL,
 revoked_at DATETIME NULL, INDEX idx_store_session_user(user_id), INDEX idx_store_session_expiry(expires_at)
) ENGINE=InnoDB;
