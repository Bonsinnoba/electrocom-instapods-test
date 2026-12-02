CREATE TABLE users (id INTEGER PRIMARY KEY, admin_version INTEGER DEFAULT 0,address TEXT,name TEXT DEFAULT 'Test', email TEXT DEFAULT '', phone TEXT DEFAULT '', role TEXT DEFAULT 'customer', status TEXT DEFAULT 'Active', region TEXT DEFAULT 'Greater Accra', loyalty_points INTEGER DEFAULT 0, email_notif INTEGER DEFAULT 0, sms_tracking INTEGER DEFAULT 0, level INTEGER DEFAULT 1, level_name TEXT DEFAULT 'Starter', created_at TEXT DEFAULT CURRENT_TIMESTAMP, avatar_text TEXT, profile_image TEXT);
INSERT INTO users (id, role) VALUES (1, 'customer'), (2, 'super'), (3, 'store_manager'), (4, 'marketing'), (5, 'accountant'), (6, 'picker');
CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, status TEXT DEFAULT 'active', category TEXT DEFAULT '', price NUMERIC, stock_quantity INTEGER, discount_percent INTEGER DEFAULT 0, sale_ends_at TEXT);
INSERT INTO products (id, name, price, stock_quantity) VALUES (1, 'A', 100, 10), (2, 'B', 90, 10);
CREATE TABLE pickup_locations (id INTEGER PRIMARY KEY, name TEXT, address TEXT, city TEXT, fee NUMERIC DEFAULT 0, is_active INTEGER DEFAULT 1);
INSERT INTO pickup_locations (id, name, address, city) VALUES (1, 'Test pickup', 'Test address', 'Accra');
CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, order_number TEXT UNIQUE, total_amount NUMERIC, coupon_code TEXT, discount_amount NUMERIC, status TEXT DEFAULT 'pending', delivery_method TEXT, pickup_location_id INTEGER, reserved_at TEXT DEFAULT CURRENT_TIMESTAMP, last_activity_at TEXT DEFAULT CURRENT_TIMESTAMP, delivery_otp TEXT, shipping_address TEXT, payment_method TEXT, payment_reference TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE order_items (id INTEGER PRIMARY KEY, order_id INTEGER, product_id INTEGER, quantity INTEGER, price_at_purchase NUMERIC);
CREATE TABLE order_status_logs (id INTEGER PRIMARY KEY, order_id INTEGER, status_key TEXT, message TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE order_idempotency (id INTEGER PRIMARY KEY, user_id INTEGER, idempotency_key TEXT, status TEXT, order_id INTEGER, payment_reference TEXT, response_json TEXT, UNIQUE(user_id, idempotency_key));
CREATE TABLE notifications (id INTEGER PRIMARY KEY, user_id INTEGER, title TEXT, message TEXT, type TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE coupons (id INTEGER PRIMARY KEY,admin_version INTEGER DEFAULT 0, code TEXT UNIQUE, discount_type TEXT DEFAULT 'fixed', discount_value NUMERIC DEFAULT 0, min_spend NUMERIC DEFAULT 0, max_uses INTEGER NULL, valid_until TEXT NULL, is_active INTEGER DEFAULT 1, current_uses INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE coupon_products (id INTEGER PRIMARY KEY, coupon_id INTEGER, product_id INTEGER);
CREATE TABLE coupon_categories (id INTEGER PRIMARY KEY, coupon_id INTEGER, category TEXT);
CREATE TABLE abandoned_carts (id INTEGER PRIMARY KEY, user_id INTEGER, status TEXT, cart_data TEXT);
CREATE TABLE revoked_tokens (id INTEGER PRIMARY KEY, token_signature TEXT, expires_at TEXT);
CREATE TABLE refresh_tokens (id INTEGER PRIMARY KEY, user_id INTEGER, token_hash TEXT, is_revoked INTEGER DEFAULT 0, revoked_at TEXT, device_fingerprint TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE api_rate_limits (id INTEGER PRIMARY KEY);
INSERT INTO api_rate_limits VALUES (1);
CREATE TABLE access_restrictions (id INTEGER PRIMARY KEY);
INSERT INTO access_restrictions VALUES (1);
CREATE TABLE test_gateway (amount INTEGER, currency TEXT);
INSERT INTO test_gateway VALUES (10000, 'GHS');

CREATE TABLE account_access_audit (id INTEGER PRIMARY KEY,actor_id INTEGER,target_id INTEGER,action VARCHAR(40),previous_value VARCHAR(50),new_value VARCHAR(50),reason VARCHAR(500),created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE coupon_change_audit (id INTEGER PRIMARY KEY,actor_id INTEGER,coupon_id INTEGER,reason VARCHAR(500),before_json TEXT,after_json TEXT,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
