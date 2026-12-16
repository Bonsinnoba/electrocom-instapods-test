-- Synthetic test schema only; never apply to the application database.
CREATE TABLE users (id INTEGER AUTO_INCREMENT PRIMARY KEY, admin_version INTEGER DEFAULT 0,auth_version INTEGER NOT NULL DEFAULT 0,address TEXT,name VARCHAR(255) DEFAULT 'Test', email VARCHAR(255) DEFAULT '', phone VARCHAR(255) DEFAULT '', role VARCHAR(255) DEFAULT 'customer', status VARCHAR(255) DEFAULT 'Active', region VARCHAR(255) DEFAULT 'Greater Accra', loyalty_points INTEGER DEFAULT 0, email_notif INTEGER DEFAULT 0, sms_tracking INTEGER DEFAULT 0, level INTEGER DEFAULT 1, level_name VARCHAR(255) DEFAULT 'Starter', created_at DATETIME DEFAULT CURRENT_TIMESTAMP, avatar_text VARCHAR(255), profile_image VARCHAR(255));
INSERT INTO users (id, role) VALUES (1, 'customer'), (2, 'super'), (3, 'store_manager'), (4, 'marketing'), (5, 'accountant'), (6, 'picker');
CREATE TABLE products (id INTEGER AUTO_INCREMENT PRIMARY KEY, name VARCHAR(255), status VARCHAR(30) DEFAULT 'active', category VARCHAR(100) DEFAULT '', price DECIMAL(10,2), stock_quantity INTEGER, discount_percent INTEGER DEFAULT 0, sale_ends_at DATETIME, colors TEXT, shipping_fee_cents INT NOT NULL DEFAULT 0);
INSERT INTO products (id, name, price, stock_quantity) VALUES (1, 'A', 100, 10), (2, 'B', 90, 10);
CREATE TABLE pickup_locations (id INTEGER AUTO_INCREMENT PRIMARY KEY, name VARCHAR(255), address VARCHAR(255), city VARCHAR(255), fee DECIMAL(10,2) DEFAULT 0, is_active INTEGER DEFAULT 1);
INSERT INTO pickup_locations (id, name, address, city) VALUES (1, 'Test pickup', 'Test address', 'Accra');
CREATE TABLE orders (id INTEGER AUTO_INCREMENT PRIMARY KEY, user_id INTEGER, order_number VARCHAR(255) UNIQUE, total_amount DECIMAL(10,2), coupon_code VARCHAR(255), discount_amount DECIMAL(10,2), status VARCHAR(255) DEFAULT 'pending', delivery_method VARCHAR(255), pickup_location_id INTEGER, reserved_at DATETIME DEFAULT CURRENT_TIMESTAMP, last_activity_at DATETIME DEFAULT CURRENT_TIMESTAMP, delivery_otp VARCHAR(255), shipping_address VARCHAR(255), payment_method VARCHAR(255), payment_reference VARCHAR(255), created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE order_items (id INTEGER AUTO_INCREMENT PRIMARY KEY, order_id INTEGER, product_id INTEGER, quantity INTEGER, price_at_purchase DECIMAL(10,2), variant_id INTEGER,variant_sku VARCHAR(255),selected_attributes TEXT,selected_color VARCHAR(80));
CREATE TABLE order_status_logs (id INTEGER AUTO_INCREMENT PRIMARY KEY, order_id INTEGER, status_key VARCHAR(255), message VARCHAR(255), created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE order_idempotency (id INTEGER AUTO_INCREMENT PRIMARY KEY, user_id INTEGER, idempotency_key VARCHAR(255), status VARCHAR(255), order_id INTEGER, payment_reference VARCHAR(255), response_json VARCHAR(255), UNIQUE(user_id, idempotency_key));
CREATE TABLE notifications (audience VARCHAR(16) NOT NULL DEFAULT 'unclassified',recipient_role VARCHAR(32) NULL,id INTEGER AUTO_INCREMENT PRIMARY KEY, user_id INTEGER, title VARCHAR(255), message VARCHAR(255), type VARCHAR(255), is_read INTEGER DEFAULT 0, dismissed_at DATETIME NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE coupons (id INTEGER AUTO_INCREMENT PRIMARY KEY,admin_version INTEGER DEFAULT 0,auth_version INTEGER NOT NULL DEFAULT 0, code VARCHAR(255) UNIQUE, discount_type VARCHAR(20) DEFAULT 'fixed', discount_value DECIMAL(10,2) DEFAULT 0, min_spend DECIMAL(10,2) DEFAULT 0, max_uses INTEGER NULL, valid_until DATETIME NULL, is_active INTEGER DEFAULT 1, current_uses INTEGER DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE coupon_products (id INTEGER AUTO_INCREMENT PRIMARY KEY, coupon_id INTEGER, product_id INTEGER);
CREATE TABLE coupon_categories (id INTEGER AUTO_INCREMENT PRIMARY KEY, coupon_id INTEGER, category VARCHAR(100));
CREATE TABLE abandoned_carts (id INTEGER AUTO_INCREMENT PRIMARY KEY, user_id INTEGER, status VARCHAR(255), cart_data TEXT, last_updated DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE revoked_tokens (id INTEGER AUTO_INCREMENT PRIMARY KEY, user_id INTEGER, token_signature VARCHAR(255), expires_at DATETIME);
CREATE TABLE refresh_tokens (id INTEGER AUTO_INCREMENT PRIMARY KEY, user_id INTEGER, token_hash VARCHAR(255), is_revoked INTEGER DEFAULT 0, revoked_at DATETIME, device_fingerprint VARCHAR(255), created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE api_rate_limits (id INTEGER AUTO_INCREMENT PRIMARY KEY);
INSERT INTO api_rate_limits VALUES (1);
CREATE TABLE access_restrictions (id INTEGER AUTO_INCREMENT PRIMARY KEY);
INSERT INTO access_restrictions VALUES (1);
CREATE TABLE test_gateway (amount INTEGER, currency VARCHAR(255));
INSERT INTO test_gateway VALUES (10000, 'GHS');

CREATE TABLE account_access_audit (id INTEGER AUTO_INCREMENT PRIMARY KEY,actor_id INTEGER,target_id INTEGER,action VARCHAR(40),previous_value VARCHAR(50),new_value VARCHAR(50),reason VARCHAR(500),created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE coupon_change_audit (id INTEGER AUTO_INCREMENT PRIMARY KEY,actor_id INTEGER,coupon_id INTEGER,reason VARCHAR(500),before_json TEXT,after_json TEXT,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE admin_pin_credentials (user_id INTEGER PRIMARY KEY,pin_hash VARCHAR(255),version INTEGER DEFAULT 1,failed_attempts INTEGER DEFAULT 0,blocked_until DATETIME,updated_at DATETIME);
CREATE TABLE admin_pin_attempts (user_id INTEGER PRIMARY KEY,failed_attempts INTEGER DEFAULT 0,blocked_until DATETIME);
CREATE TABLE admin_pin_sessions (id VARCHAR(64) PRIMARY KEY,user_id INTEGER,refresh_hash VARCHAR(64) UNIQUE,created_at DATETIME,expires_at DATETIME,last_activity_at DATETIME,locked_at DATETIME,revoked_at DATETIME,pin_version INTEGER DEFAULT 0);
CREATE TABLE admin_pin_audit (id INTEGER AUTO_INCREMENT PRIMARY KEY,user_id INTEGER,session_id VARCHAR(64),action VARCHAR(40),created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
INSERT INTO admin_pin_credentials (user_id,pin_hash,updated_at) VALUES (2,'fixture-placeholder',UTC_TIMESTAMP());
INSERT INTO admin_pin_sessions (id,user_id,refresh_hash,created_at,expires_at,last_activity_at,pin_version) VALUES ('fixture-session-2',2,'fixture-refresh-2',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 HOUR),UTC_TIMESTAMP(),1);
INSERT INTO admin_pin_credentials (user_id,pin_hash,updated_at) VALUES (3,'fixture-placeholder',UTC_TIMESTAMP());
INSERT INTO admin_pin_sessions (id,user_id,refresh_hash,created_at,expires_at,last_activity_at,pin_version) VALUES ('fixture-session-3',3,'fixture-refresh-3',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 HOUR),UTC_TIMESTAMP(),1);
INSERT INTO admin_pin_credentials (user_id,pin_hash,updated_at) VALUES (4,'fixture-placeholder',UTC_TIMESTAMP());
INSERT INTO admin_pin_sessions (id,user_id,refresh_hash,created_at,expires_at,last_activity_at,pin_version) VALUES ('fixture-session-4',4,'fixture-refresh-4',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 HOUR),UTC_TIMESTAMP(),1);
INSERT INTO admin_pin_credentials (user_id,pin_hash,updated_at) VALUES (5,'fixture-placeholder',UTC_TIMESTAMP());
INSERT INTO admin_pin_sessions (id,user_id,refresh_hash,created_at,expires_at,last_activity_at,pin_version) VALUES ('fixture-session-5',5,'fixture-refresh-5',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 HOUR),UTC_TIMESTAMP(),1);
INSERT INTO admin_pin_credentials (user_id,pin_hash,updated_at) VALUES (6,'fixture-placeholder',UTC_TIMESTAMP());
INSERT INTO admin_pin_sessions (id,user_id,refresh_hash,created_at,expires_at,last_activity_at,pin_version) VALUES ('fixture-session-6',6,'fixture-refresh-6',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 HOUR),UTC_TIMESTAMP(),1);

-- Additive picker workflow fixture.
CREATE TABLE IF NOT EXISTS picking_queue_lock (id INT PRIMARY KEY,last_run_at DATETIME NULL);
INSERT IGNORE INTO picking_queue_lock(id) VALUES(1);
CREATE TABLE IF NOT EXISTS picker_shifts (id INT AUTO_INCREMENT PRIMARY KEY,user_id INT NOT NULL,opened_at DATETIME NOT NULL,closed_at DATETIME NULL,available TINYINT NOT NULL DEFAULT 1,available_since DATETIME NULL,available_seconds INT NOT NULL DEFAULT 0,assigned_units DECIMAL(12,2) NOT NULL DEFAULT 0,missed_streak INT NOT NULL DEFAULT 0,last_assignment_at DATETIME NULL,INDEX picker_shift_user(user_id,closed_at));
CREATE TABLE IF NOT EXISTS picking_orders (order_id INT PRIMARY KEY,stage VARCHAR(30) NOT NULL DEFAULT 'queued',picker_id INT NULL,inspector_id INT NULL,assignment_id INT NULL,version INT NOT NULL DEFAULT 0,effort DECIMAL(10,2) NOT NULL DEFAULT 0,inspection_round INT NOT NULL DEFAULT 0,queued_at DATETIME NOT NULL,ack_deadline DATETIME NULL,inspection_passed_at DATETIME NULL,inspection_fingerprint CHAR(64) NULL,packed_at DATETIME NULL,updated_at DATETIME NOT NULL,INDEX picking_stage(stage,queued_at));
CREATE TABLE IF NOT EXISTS picking_assignments (id INT AUTO_INCREMENT PRIMARY KEY,order_id INT NOT NULL,picker_id INT NOT NULL,shift_id INT NOT NULL,kind VARCHAR(20) NOT NULL,assigned_at DATETIME NOT NULL,accepted_at DATETIME NULL,finished_at DATETIME NULL,outcome VARCHAR(30) NOT NULL DEFAULT 'offered',reason TEXT NOT NULL,INDEX picker_assignment_history(picker_id,id),INDEX picking_assignment_order(order_id));
CREATE TABLE IF NOT EXISTS picking_inspections (id INT AUTO_INCREMENT PRIMARY KEY,order_id INT NOT NULL,round_number INT NOT NULL,picker_id INT NOT NULL,inspector_id INT NOT NULL,passed TINYINT NOT NULL,snapshot_json JSON NOT NULL,created_at DATETIME NOT NULL,UNIQUE KEY picking_inspection_round(order_id,round_number));
CREATE TABLE IF NOT EXISTS picking_incidents (id INT AUTO_INCREMENT PRIMARY KEY,order_id INT NOT NULL,line_id INT NOT NULL,picker_id INT NOT NULL,kind VARCHAR(30) NOT NULL,source VARCHAR(20) NOT NULL DEFAULT 'inspection',details TEXT NOT NULL,state VARCHAR(20) NOT NULL DEFAULT 'pending',reviewer_id INT NULL,review_reason TEXT NULL,created_at DATETIME NOT NULL,reviewed_at DATETIME NULL,UNIQUE KEY picking_incident_line(order_id,line_id),INDEX picker_incident_score(picker_id,state));

CREATE TABLE security_request_limits (bucket_key VARCHAR(64) PRIMARY KEY,requests INTEGER NOT NULL,expires_at DATETIME NOT NULL);

CREATE TABLE product_variants (id INTEGER PRIMARY KEY,product_id INTEGER,sku VARCHAR(255),attributes TEXT,price_modifier DECIMAL(10,2),stock_quantity INTEGER,image_url TEXT);

CREATE TABLE storefront_sessions(id VARCHAR(64) PRIMARY KEY,user_id INTEGER,refresh_hash VARCHAR(64) UNIQUE,created_at DATETIME,expires_at DATETIME,last_activity_at DATETIME,revoked_at DATETIME);
INSERT INTO storefront_sessions(id,user_id,refresh_hash,created_at,expires_at,last_activity_at) VALUES('fixture-store-1',1,'fixture-store-refresh-1',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),UTC_TIMESTAMP());
INSERT INTO storefront_sessions(id,user_id,refresh_hash,created_at,expires_at,last_activity_at) VALUES('fixture-store-2',2,'fixture-store-refresh-2',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),UTC_TIMESTAMP());
INSERT INTO storefront_sessions(id,user_id,refresh_hash,created_at,expires_at,last_activity_at) VALUES('fixture-store-3',3,'fixture-store-refresh-3',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),UTC_TIMESTAMP());
INSERT INTO storefront_sessions(id,user_id,refresh_hash,created_at,expires_at,last_activity_at) VALUES('fixture-store-4',4,'fixture-store-refresh-4',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),UTC_TIMESTAMP());
INSERT INTO storefront_sessions(id,user_id,refresh_hash,created_at,expires_at,last_activity_at) VALUES('fixture-store-5',5,'fixture-store-refresh-5',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),UTC_TIMESTAMP());
INSERT INTO storefront_sessions(id,user_id,refresh_hash,created_at,expires_at,last_activity_at) VALUES('fixture-store-6',6,'fixture-store-refresh-6',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),UTC_TIMESTAMP());

CREATE TABLE IF NOT EXISTS picking_checklists(order_id INT PRIMARY KEY, snapshot_json TEXT NOT NULL, submitted_by INT NOT NULL, submitted_at DATETIME NOT NULL);
CREATE TABLE IF NOT EXISTS picking_paid_lines(line_id INT PRIMARY KEY,order_id INT NOT NULL,quantity INT NOT NULL,value_cents INT NOT NULL,base_cents INT NOT NULL,discount_cents INT NOT NULL,tax_cents INT NOT NULL);
CREATE TABLE IF NOT EXISTS picking_shortages(id INT AUTO_INCREMENT PRIMARY KEY,order_id INT NOT NULL,line_id INT NOT NULL,user_id INT NOT NULL,quantity INT NOT NULL,credit_cents INT NOT NULL,state VARCHAR(30) NOT NULL DEFAULT 'awaiting_customer',inspector_id INT NOT NULL,original_json TEXT NOT NULL,replacement_variant_id INT NULL,replacement_line_id INT NULL,quote_cents INT NULL,topup_cents INT NULL,reference VARCHAR(100) NULL UNIQUE,authorization_url TEXT NULL,reserved_until DATETIME NULL,stock_held INT NOT NULL DEFAULT 0,choice_key VARCHAR(64) NULL,choice_hash CHAR(64) NULL,created_at DATETIME NOT NULL,resolved_at DATETIME NULL,INDEX shortage_order_state(order_id,state),INDEX shortage_user_state(user_id,state),INDEX shortage_expiry(state,reserved_until));
CREATE TABLE IF NOT EXISTS picking_topups(reference VARCHAR(100) PRIMARY KEY,shortage_id INT NOT NULL,user_id INT NOT NULL,amount_cents INT NOT NULL,status VARCHAR(30) NOT NULL DEFAULT 'pending',verified_at DATETIME NULL,created_at DATETIME NOT NULL,INDEX topup_shortage(shortage_id,status),INDEX topup_state(status,created_at));


CREATE TABLE IF NOT EXISTS order_pricing_breakdowns(order_id INT PRIMARY KEY,item_cents INT NOT NULL,discount_cents INT NOT NULL,tax_cents INT NOT NULL,shipping_cents INT NOT NULL,base_shipping_cents INT NULL,item_shipping_cents INT NULL);

CREATE TABLE IF NOT EXISTS staff_access_policy(id INT PRIMARY KEY,enabled INT NOT NULL DEFAULT 0,closed INT NOT NULL DEFAULT 0,weekly_json TEXT NOT NULL,version INT NOT NULL DEFAULT 0,updated_at DATETIME NULL);
INSERT IGNORE INTO staff_access_policy(id,weekly_json) VALUES(1,'[]');
CREATE TABLE IF NOT EXISTS staff_access_overrides(user_id INT PRIMARY KEY,blocked_until DATETIME NULL,allowed_until DATETIME NULL,weekly_json TEXT NULL,reason TEXT NOT NULL,updated_by INT NOT NULL,updated_at DATETIME NOT NULL);
CREATE TABLE IF NOT EXISTS order_handover_codes(order_id INT PRIMARY KEY,code_hash VARCHAR(255) NOT NULL,code_cipher TEXT NOT NULL,expires_at DATETIME NOT NULL,failed_attempts INT NOT NULL DEFAULT 0,blocked_until DATETIME NULL,used_at DATETIME NULL,verified_by INT NULL);
CREATE TABLE IF NOT EXISTS shortage_outreach(id INT AUTO_INCREMENT PRIMARY KEY,shortage_id INT NOT NULL,stage VARCHAR(24) NOT NULL,channel VARCHAR(12) NOT NULL,status VARCHAR(32) NOT NULL,queue_id INT NULL,created_at DATETIME NOT NULL,updated_at DATETIME NOT NULL,UNIQUE KEY shortage_outreach_once(shortage_id,stage,channel));

ALTER TABLE picking_shortages ADD COLUMN refund_cents INT NULL;

ALTER TABLE admin_pin_sessions ADD COLUMN idle_seconds INT NOT NULL DEFAULT 1800;

CREATE TABLE IF NOT EXISTS notification_queue(id INT AUTO_INCREMENT PRIMARY KEY,type VARCHAR(50),recipient VARCHAR(255),subject VARCHAR(255),message TEXT,payload TEXT,status VARCHAR(30) DEFAULT 'pending',attempts INT DEFAULT 0,last_error TEXT,scheduled_at DATETIME DEFAULT CURRENT_TIMESTAMP,created_at DATETIME DEFAULT CURRENT_TIMESTAMP,processed_at DATETIME NULL);
