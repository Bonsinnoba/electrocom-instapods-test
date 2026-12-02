"""Install and exercise the actual baseline on disposable loopback MySQL only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import unittest

import regression as harness

ROOT = Path(__file__).resolve().parents[1]


class FreshDatabase(unittest.TestCase):
    # Reuse the isolated HTTP server and fake gateway, not the simplified schema.
    mysql = classmethod(harness.Regression.mysql.__func__)
    sql = harness.Regression.sql
    request = harness.Regression.request
    checkout = harness.Regression.checkout

    @classmethod
    def setUpClass(cls):
        harness.Regression.setUpClass.__func__(cls)
        cls.install_env = os.environ.copy()
        cls.install_env.update(DB_HOST='127.0.0.1', DB_PORT=str(harness.ARGS.mysql_port),
                               DB_NAME=cls.database, DB_USER='root', DB_PASS='', DB_SSL='false')

    @classmethod
    def tearDownClass(cls):
        harness.Regression.tearDownClass.__func__(cls)

    def install(self, name=None, env=None):
        return subprocess.run(self.php + [str(ROOT / 'tools/install_database.php'),
                              '--database=' + (name or self.database)],
                              env=env or self.install_env, capture_output=True, text=True)

    def setUp(self):
        self.mysql(f'DROP DATABASE `{self.database}`; CREATE DATABASE `{self.database}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', database=False)
        result = self.install()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.mysql("""
            INSERT INTO users (id,name,email,password_hash,role,email_notif,sms_tracking) VALUES
              (1,'Customer','customer@example.invalid','unused','customer',0,0),
              (2,'Super','super@example.invalid','unused','super',0,0),
              (3,'Manager','manager@example.invalid','unused','store_manager',0,0);
            INSERT INTO products (id,name,price,stock_quantity) VALUES (1,'A',100,10),(2,'B',90,10);
            INSERT INTO pickup_locations (id,name,address,city) VALUES (1,'Test pickup','Test address','Accra');
            CREATE TABLE test_gateway (amount INT, currency VARCHAR(10));
            INSERT INTO test_gateway VALUES (10000,'GHS');
        """)

    def test_installed_baseline_and_migration_manifest(self):
        rows = self.mysql('SELECT version,sha256 FROM schema_baselines')
        self.assertEqual(rows, [('2026-11-28', hashlib.sha256((ROOT / 'api/schema.sql').read_bytes()).hexdigest())])
        recorded = {row[0] for row in self.mysql('SELECT filename FROM migrations')}
        self.assertEqual(recorded, {p.name for p in (ROOT / 'api/migrations').glob('*.sql')})
        tables = {row[0] for row in self.mysql('SHOW TABLES')}
        self.assertEqual(len(tables - {'test_gateway'}), 57)
        self.assertFalse(tables & {'store_branches', 'picking_tasks', 'knowledge_base'})

    def test_reinstall_refuses_without_changing_existing_data(self):
        result = self.install()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Database is not empty', result.stderr)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1'), [(10,)])
        self.assertEqual(self.sql('SELECT COUNT(*) FROM schema_baselines'), [(1,)])

    def test_missing_environment_and_mismatched_target_fail_closed(self):
        env = dict(self.install_env)
        env.pop('DB_HOST')
        result = self.install(env=env)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Missing process environment variable: DB_HOST', result.stderr)
        result = self.install(name='different_database')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('--database must exactly match DB_NAME', result.stderr)

    def test_catalog_queries_work_without_endpoint_schema_repair(self):
        for path in ['/api/get_products.php', '/api/get_pickup_locations.php',
                     '/api/admin_orders.php', '/api/admin_returns.php', '/api/admin_refund.php?order_id=1']:
            status, body, _ = self.request(path, user=2, role='super')
            with self.subTest(path=path):
                self.assertLess(status, 500, body)
                self.assertIsInstance(json.loads(body), (dict, list))
        status, body, _ = self.request('/api/get_products.php', user=None)
        self.assertEqual(status, 200, body)
        self.assertIn('"name":"A"', body)

    def test_policy_migration_archives_once_and_preserves_disabled_promotions(self):
        self.sql("UPDATE flash_sale_banner_settings SET is_enabled=1,include_promotion_items=0,low_stock_enabled=1 WHERE id=1")
        env=self.install_env.copy()
        env.update(JWT_SECRET=harness.SECRET.decode(), APP_ENV='production', DB_AUTO_REPAIR='false')
        command=self.php+[str(ROOT/'tools/migrate_settings_policy.php'),'--apply']
        first=subprocess.run(command,env=env,capture_output=True,text=True)
        self.assertEqual(first.returncode,0,first.stderr)
        self.assertEqual(self.sql('SELECT is_enabled,include_promotion_items,low_stock_enabled,new_arrivals_days FROM flash_sale_banner_settings WHERE id=1'),[(0,1,0,7)])
        snapshot=self.sql('SELECT snapshot_json FROM settings_policy_archive')[0][0]
        self.assertIn('site_settings',json.loads(snapshot))
        second=subprocess.run(command,env=env,capture_output=True,text=True)
        self.assertEqual(second.returncode,0,second.stderr)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM settings_policy_archive'),[(1,)])

    def test_admin_analytics_handles_baseline_and_optional_channel_column(self):
        self.sql("INSERT INTO orders (id,user_id,total_amount,status) VALUES (101,1,100,'processing'),(102,1,99,'pending')")
        self.sql('INSERT INTO order_items (order_id,product_id,quantity,price_at_purchase) VALUES (101,1,1,100),(102,1,1,99)')
        for channel in ['online','pos']:
            if channel=='pos':
                self.sql('ALTER TABLE orders ADD COLUMN order_type VARCHAR(20) NULL')
                self.sql("UPDATE orders SET order_type='pos' WHERE id=101")
                (self.site/'api/data/analytics_cache_policy_v1.json').unlink(missing_ok=True)
            status,body,_=self.request('/api/admin_analytics.php',user=2,role='super')
            self.assertEqual(status,200,body)
            data=json.loads(body)['data']
            self.assertEqual(float(data['total_revenue']),100)
            self.assertEqual(float(data['revenue_'+channel]),100)
            self.assertEqual(data['pending_orders'],1)
            self.assertEqual(float(data['avg_order_value']),100)
            self.assertEqual(int(data['top_products'][0]['total_sold']),1)
        self.assertEqual(self.request('/api/admin_analytics.php',user=1,role='customer')[0],403)

    def test_promotion_settings_require_admin_and_preserve_omitted_values(self):
        path = '/api/flash_sale_banner_settings.php'
        for user, role in [(None, 'customer'), (1, 'customer')]:
            status, body, _ = self.request(path, 'POST', {'promotion_items_limit': 9}, user=user, role=role)
            self.assertIn(status, [401, 403], body)
        status, body, _ = self.request(path, 'POST', {'promotion_items_limit': 3, 'is_enabled': False}, user=2, role='super')
        self.assertEqual(status, 200, body)
        status, body, _ = self.request(path, 'POST', {'popular_enabled': False}, user=2, role='super')
        self.assertEqual(status, 200, body)
        status, body, _ = self.request(path, user=None)
        data = json.loads(body)['data']
        self.assertEqual(int(data['promotion_items_limit']), 3)
        self.assertEqual(int(data['is_enabled']), 0)
        for payload in [{'promotion_items_limit': 0}, {'promotion_items_limit': 21}, {'promotion_items_limit': 2.5}, {'is_enabled': 'wrong'}, {'low_stock_enabled': True}, {'new_arrivals_days': 90}, {'flash_sale_title': 'Other'}]:
            status, body, _ = self.request(path, 'POST', payload, user=2, role='super')
            self.assertEqual(status, 400, body)
        self.assertEqual(self.sql('SELECT promotion_items_limit FROM flash_sale_banner_settings WHERE id=1'), [(3,)])

    def test_popularity_counts_recent_paid_units_only(self):
        for index, (status, days, quantity) in enumerate([('processing', 1, 2), ('shipped', 2, 3), ('delivered', 45, 7), ('pending', 0, 4), ('cancelled', 0, 5)]):
            self.sql("INSERT INTO orders (id,user_id,order_number,total_amount,status,created_at) VALUES (?,1,?,100,?,DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY))", (100+index, 'SALES-'+str(index), status, days))
            self.sql('INSERT INTO order_items (order_id,product_id,quantity,price_at_purchase) VALUES (?,1,?,100)', (100+index, quantity))
        status, body, _ = self.request('/api/get_products.php', user=None)
        self.assertEqual(status, 200, body)
        products = {int(p['id']): p for p in json.loads(body)['data']}
        self.assertEqual(products[1]['sold_last_30_days'], 5)
        self.assertEqual(products[1]['total_sold'], 12)
        self.assertEqual(products[2]['sold_last_30_days'], 0)

    test_paid_checkout_deducts_stock = harness.Regression.test_paid_checkout_deducts_stock
    test_pending_cancellation_does_not_inflate_stock = harness.Regression.test_pending_cancellation_does_not_inflate_stock
    test_repeated_checkout_with_same_key_returns_same_order = harness.Regression.test_repeated_checkout_with_same_key_returns_same_order

    def test_picker_and_pickup_handoff_use_current_schema(self):
        order = self.checkout(payment_reference='offline-paid')
        order_id = order['order_id']
        for stage in ['received', 'picked', 'dispatched']:
            status, body, _ = self.request('/api/admin_orders.php', 'POST',
                {'action': 'picker_update', 'id': str(order_id), 'stage': stage}, user=2, role='super')
            self.assertEqual(status, 200, body)
            self.assertTrue(json.loads(body)['success'], body)
        self.sql("UPDATE orders SET delivery_otp='123456' WHERE id=?", (order_id,))
        status, body, _ = self.request('/api/admin_orders.php', 'POST',
            {'action': 'verify_delivery', 'id': str(order_id), 'otp': '123456'}, user=2, role='super')
        self.assertEqual(status, 200, body)
        self.assertTrue(json.loads(body)['success'], body)
        self.assertEqual(self.sql('SELECT status FROM orders WHERE id=?', (order_id,)), [('delivered',)])
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1'), [(9,)])

    def test_real_database_bootstrap_works_with_repair_disabled(self):
        status, body, _ = self.request('/api/test_real_boot.php', user=None)
        self.assertEqual(status, 200, body)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM traffic_logs'), [(1,)])
        self.sql("INSERT INTO access_restrictions (type,value,reason) VALUES ('ip','127.0.0.1','offline-test')")
        self.assertEqual(self.request('/api/test_real_boot.php', user=None)[0], 403)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--php', required=True)
    parser.add_argument('--mysql-client', required=True)
    parser.add_argument('--mysql-port', type=int, default=33317)
    harness.ARGS = parser.parse_args()
    unittest.main(argv=['fresh_database.py'], verbosity=2)
