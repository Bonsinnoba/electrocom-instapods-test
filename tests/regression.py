"""Offline HTTP regressions. Usage: python tests/regression.py --php PATH/TO/php.exe

Runs real endpoint copies in a temporary directory with synthetic SQLite data.
The fixture translates MySQL date/locking syntax; it does NOT test MySQL locks,
DDL, production configuration, SMTP, or real payment-gateway behavior.
"""
import argparse
from contextlib import closing
import base64
import hashlib
import hmac
import http.client
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time
import unittest
import uuid
import re

ROOT = Path(__file__).resolve().parents[1]
SECRET = b'test-only-' * 8


def token(user=1, role='customer', app=None):
    encode = lambda value: base64.urlsafe_b64encode(value).rstrip(b'=')
    body = b'.'.join(encode(json.dumps(v).encode()) for v in (
        {'alg': 'HS256', 'typ': 'JWT'}, {'user_id': user, 'role': role, 'store_sid':'fixture-store-'+str(user) if user==1 or app=='storefront' else None, 'admin_sid': 'fixture-session-'+str(user) if user and user>=2 and app!='storefront' else None, **({'session_app':app} if app else {}), 'exp': int(time.time()) + 600}))
    return (body + b'.' + encode(hmac.new(SECRET, body, hashlib.sha256).digest())).decode()


class Regression(unittest.TestCase):
    @classmethod
    def mysql(cls, sql, database=True):
        # This runner only targets a disposable database on loopback, never a
        # database supplied by application configuration or production credentials.
        assert re.fullmatch(r'electrocom_audit_[a-f0-9]+', cls.database)
        args = [ARGS.mysql_client, '--no-defaults', '--host=127.0.0.1',
                f'--port={ARGS.mysql_port}', '--user=root', '--batch', '--raw', '--skip-column-names']
        if database: args.append(cls.database)
        result = subprocess.run(args, input=sql, capture_output=True, text=True, check=True)
        def value(text):
            if text == 'NULL': return None
            try: return int(text)
            except ValueError:
                try: return float(text)
                except ValueError: return text
        return [tuple(value(v) for v in line.split('\t')) for line in result.stdout.splitlines()]

    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='electrocom-offline-')
        cls.site = Path(cls.temp.name)
        shutil.copytree(ROOT / 'app', cls.site / 'app', ignore=shutil.ignore_patterns('vendor', '.env*', 'logs', 'cache'))
        shutil.copytree(ROOT / 'api', cls.site / 'api', ignore=shutil.ignore_patterns('vendor', '.env*', 'uploads', 'backups', 'logs', 'data'))
        shutil.copy2(ROOT / 'index.php', cls.site / 'index.php')
        shutil.copy2(ROOT / 'tests/fixtures/bootstrap.php', cls.site / 'app/db.php')
        (cls.site / 'app/brand_settings.php').write_text("<?php function eh_merged_super_settings() { return array_replace(['vatRate'=>0, 'allowDoorToDoorDelivery'=>true], json_decode(@file_get_contents(dirname(__DIR__) . '/test-settings.json'), true) ?: []); } function eh_brand_site_name() { return 'Offline'; }")
        with (cls.site / 'app/brand_settings.php').open('a') as brand_fixture:
            brand_fixture.write(" function eh_brand_invoice_block(){return ['name'=>'Offline','email'=>'offline@example.invalid','phone_line'=>'','address'=>'','footer_note'=>''];}")
        (cls.site / 'app/cache.php').write_text('<?php function eh_cache_delete($key, $group = null) {}')
        (cls.site / 'app/cors_middleware.php').write_text('<?php')
        (cls.site / 'api/email/EmailEngine.php').write_text('<?php class EmailEngine {}')
        (cls.site / 'api/test_webhook_retry.php').write_text("<?php require_once __DIR__.'/../app/db.php';require_once __DIR__.'/../app/paystack_events.php';try{applyVerifiedPaystackEvent($pdo,json_decode(file_get_contents('php://input'),true));echo json_encode(['success'=>true]);}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();http_response_code(400);echo json_encode(['success'=>false,'message'=>$e->getMessage()]);}")
        (cls.site/'api/test_handover_store.php').write_text("<?php require __DIR__.'/../app/db.php';require __DIR__.'/../app/handover.php';$b=json_decode(file_get_contents('php://input'),true);handoverStore($pdo,(int)$b['order_id'],$b['code']);sendResponse(true,'Seeded');")
        (cls.site / 'api/test_security.php').write_text("<?php require_once __DIR__ . '/../app/db.php'; echo json_encode(['super' => isSuperAdmin($pdo)]);")
        shutil.copy2(ROOT / 'app/cors_middleware.php', cls.site / 'app/test_real_cors.php')
        (cls.site / 'api/test_origin.php').write_text("<?php require __DIR__.'/../app/db.php';require __DIR__.'/../app/test_real_cors.php';echo json_encode(['success'=>interfaceRequestAllowed($_GET['app']??'storefront')]);")
        (cls.site / 'api/test_oauth_flow.php').write_text("<?php require __DIR__.'/../app/db.php';require __DIR__.'/../app/oauth_flow.php';$data=json_decode(file_get_contents('php://input'),true)?:[];if(($data['action']??'')==='start'){rememberOAuthFlow('test-state','google','test-verifier');echo json_encode(['success'=>true]);}else{echo json_encode(['verifier'=>consumeOAuthFlow($data['state']??null,$data['provider']??'google')]);}")
        (cls.site / 'app/.env').write_text('OFFLINE_SENTINEL_DO_NOT_SERVE=1')
        (cls.site / 'public/admin').mkdir(parents=True)
        (cls.site / 'public/index.html').write_text('OFFLINE STOREFRONT')
        (cls.site / 'public/admin/index.html').write_text('OFFLINE ADMIN')
        (cls.site / 'public/app.js').write_text('console.log("offline")')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            cls.port = sock.getsockname()[1]
        cls.log = (cls.site / 'server.log').open('w')
        cls.addClassCleanup(cls.log.close)
        php = Path(ARGS.php).resolve()
        cls.database = 'electrocom_audit_' + uuid.uuid4().hex[:12]
        env = os.environ.copy()
        env.pop('ELECTROCOM_TEST_MYSQL_DSN', None)
        if ARGS.mysql_client:
            cls.mysql(f'CREATE DATABASE `{cls.database}`', database=False)
            env['ELECTROCOM_TEST_MYSQL_DSN'] = f'mysql:host=127.0.0.1;port={ARGS.mysql_port};dbname={cls.database};charset=utf8mb4'
            shutil.copy2(ROOT / 'app/db.php', cls.site / 'app/real_db.php')
            (cls.site / 'fixture-config.json').write_text(json.dumps({
                'DB_HOST': '127.0.0.1', 'DB_PORT': ARGS.mysql_port, 'DB_USER': 'root', 'DB_PASS': '',
                'DB_NAME': cls.database, 'DB_SSL': False, 'DB_AUTO_REPAIR': False,
                'JWT_SECRET': SECRET.decode(), 'APP_ENV': 'production', 'ALLOWED_ORIGINS': [],
            }))
            (cls.site / 'app/config.php').write_text("<?php $config = json_decode(file_get_contents(dirname(__DIR__) . '/fixture-config.json'), true); $GLOBALS['config'] = $config; return $config;")
            (cls.site / 'api/test_real_boot.php').write_text("<?php require __DIR__ . '/../app/real_db.php'; echo json_encode(['success'=>true]);")
        cls.php = [str(php), '-n', '-d', f'extension_dir={php.parent / "ext"}', '-d', 'extension=pdo_mysql', '-d', 'extension=mbstring', '-d', 'extension=fileinfo', '-d', 'extension=gd', '-d', 'extension=openssl']
        cls.env = env
        cls.server = subprocess.Popen([str(php), '-n', '-d', f'extension_dir={php.parent / "ext"}',
            '-d', 'extension=pdo_sqlite', '-d', 'extension=pdo_mysql', '-d', 'extension=mbstring', '-d', 'extension=fileinfo', '-d', 'extension=gd', '-d', 'extension=openssl', '-d', 'display_errors=0', '-S', f'127.0.0.1:{cls.port}', 'index.php'],
            cwd=cls.site, stdout=cls.log, stderr=cls.log, env=env)
        for _ in range(100):
            try:
                with socket.create_connection(('127.0.0.1', cls.port), timeout=.1):
                    break
            except OSError:
                time.sleep(.05)
        else:
            raise RuntimeError('Local PHP server did not start')

    @classmethod
    def tearDownClass(cls):
        cls.server.terminate()
        cls.server.wait(timeout=10)
        cls.log.close()
        if ARGS.mysql_client: cls.mysql(f'DROP DATABASE `{cls.database}`', database=False)
        cls.temp.cleanup()

    def setUp(self):
        (self.site / 'test-settings.json').write_text('{}')
        (self.site / 'origin-policy.json').unlink(missing_ok=True)
        (self.site / 'refund-mode.txt').write_text('success')
        (self.site / 'refund-calls.log').write_text('')
        if ARGS.mysql_client:
            self.mysql(f'DROP DATABASE `{self.database}`; CREATE DATABASE `{self.database}`', database=False)
            self.mysql((ROOT / 'tests/fixtures/schema_mysql.sql').read_text())
            return
        self.dbfile = self.site / 'fixture.sqlite'
        if self.dbfile.exists():
            self.dbfile.unlink()
        with closing(sqlite3.connect(self.dbfile)) as db:
            db.executescript((ROOT / 'tests/fixtures/schema.sql').read_text())

    def sql(self, sql, args=()):
        if ARGS.mysql_client:
            sql = re.sub(r"datetime\('now',\s*'([+-])(\d+) (minute|hour|day)s?'\)",lambda m:f"DATE_{'ADD' if m[1]=='+' else 'SUB'}(UTC_TIMESTAMP(), INTERVAL {m[2]} {m[3].upper()})",sql,flags=re.I)
            for arg in args:
                literal = str(arg) if isinstance(arg, (int, float)) else "'" + str(arg).replace('\\', '\\\\').replace("'", "''") + "'"
                sql = sql.replace('?', literal, 1)
            return self.mysql(sql)
        with closing(sqlite3.connect(self.dbfile)) as db:
            result = db.execute(sql, args).fetchall()
            db.commit()
            return result

    def request(self, path, method='GET', body=None, user=1, role='customer', headers=None):
        hdrs = {'Content-Type': 'application/json'}
        if user is not None:
            hdrs['Authorization'] = 'Bearer ' + token(user, role)
        hdrs.update(headers or {})
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
        conn.request(method, path, None if body is None else json.dumps(body), hdrs)
        response = conn.getresponse()
        result = response.status, response.read().decode(errors='replace'), response.getheaders()
        conn.close()
        return result

    def checkout(self, **changes):
        body = {'items': [{'id': 1, 'quantity': 1}], 'delivery_method': 'pickup', 'pickup_location_id': 1}
        body.update(changes)
        status, text, _ = self.request('/api/orders.php', 'POST', body)
        self.assertEqual(status, 200, text)
        result = json.loads(text)
        self.assertTrue(result.get('success'), result)
        return result

    def add_coupon(self, kind='percent', value=10):
        self.sql('INSERT INTO coupons (id,code,discount_type,discount_value) VALUES (1,?,?,?)', ('ADMIN10', kind, value))

    def coupon_quote(self, items=None, **changes):
        body = {'code': 'ADMIN10', 'cartTotal': 99999, 'cartItems': items or [{'id': 1, 'quantity': 1, 'price': 99999, 'category': 'Forged'}]}
        body.update(changes)
        status, text, _ = self.request('/api/coupons.php?action=validate', 'POST', body)
        return status, json.loads(text)

    def admin_tool_fixture(self):
        if ARGS.mysql_client: self.skipTest('Admin tool fixture currently targets SQLite contracts; native lock tests run separately.')
        for column in ['version INTEGER DEFAULT 0','image_url TEXT','gallery TEXT','specs TEXT','included TEXT','directions TEXT','datasheet_url TEXT','rating NUMERIC DEFAULT 0','description TEXT','product_code TEXT','location TEXT','aisle TEXT','rack TEXT','bin TEXT','created_at TEXT']:
            self.sql('ALTER TABLE products ADD COLUMN '+column)
        self.sql('ALTER TABLE orders ADD COLUMN delivered_at TEXT')
        self.sql("CREATE TABLE categories (id INTEGER PRIMARY KEY,name TEXT UNIQUE,slug TEXT UNIQUE,description TEXT,icon TEXT,display_order INTEGER,is_active INTEGER DEFAULT 1,updated_at TEXT)")
        self.sql("INSERT INTO categories (id,name,slug,display_order) VALUES (1,'Sensors','sensors',1),(2,'Modules','modules',2)")
        self.sql("UPDATE products SET category='Sensors',product_code='SKU-' || id,colors='[]',gallery='[]',included='[]',specs='{}'")
        self.sql('CREATE TABLE IF NOT EXISTS product_variants (id INTEGER PRIMARY KEY,product_id INTEGER,sku TEXT,attributes TEXT,price_modifier NUMERIC,stock_quantity INTEGER,image_url TEXT)')
        self.sql("CREATE TABLE order_missing_items (id INTEGER PRIMARY KEY,order_id INTEGER,product_id INTEGER,product_name TEXT,qty_missing INTEGER,reason TEXT,reported_by INTEGER,status TEXT DEFAULT 'open')")
        self.sql("CREATE TABLE order_returns (id INTEGER PRIMARY KEY,order_id INTEGER,product_id INTEGER,order_item_id INTEGER,quantity INTEGER,reason TEXT,status TEXT DEFAULT 'processed',processed_by INTEGER,resolution_note TEXT,resolved_at TEXT,restock INTEGER DEFAULT 1,source_report_id INTEGER UNIQUE,created_at TEXT DEFAULT CURRENT_TIMESTAMP)")


    def tool_post(self,path,body,user=2):
        status,text,_=self.request('/api/'+path,'POST',body,user=user,role={2:'super',3:'store_manager',4:'marketing',5:'accountant',6:'picker'}.get(user,'customer'),headers={'X-App-ID':'admin'} if path.startswith('get_notifications.php') else None)
        return status,json.loads(text)

    def catalog_payload(self,**changes):
        result={'action':'update','id':1,'name':'Revised sensor','category':'Sensors','price':120,'stock':10,'status':'active','image':'','gallery':[],'colors':'[]','included':'[]','specs':'{}','variants':[],'expected_version':0,'expected_physical_stock':10}
        result.update(changes)
        return result

    def test_catalog_conflicts_preserve_stock_and_latest_edit(self):
        self.admin_tool_fixture()
        status,result=self.tool_post('admin_products.php',self.catalog_payload());self.assertEqual(status,200,result)
        status,result=self.tool_post('admin_products.php',self.catalog_payload(stock=50))
        self.assertEqual(status,409,result)
        self.assertEqual(self.sql('SELECT stock_quantity,version,name FROM products WHERE id=1')[0],(10,1,'Revised sensor'))
        self.sql('UPDATE products SET stock_quantity=8 WHERE id=1')
        self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(expected_version=1))[0],409)

    def test_catalog_reservations_are_separate_and_block_stock_reduction(self):
        self.admin_tool_fixture()
        self.sql("INSERT INTO orders (id,user_id,status) VALUES (20,1,'pending')")
        self.sql('INSERT INTO order_items (order_id,product_id,quantity) VALUES (20,1,3)')
        status,text,_=self.request('/api/admin_catalog.php',user=2,role='super')
        self.assertEqual(status,200,text)
        p=next(p for p in json.loads(text)['data'] if p['id']==1)
        self.assertEqual((p['physical_stock'],p['reserved_stock'],p['available_stock']),(10,3,7))
        self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(stock=2))[0],409)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],10)

    def test_catalog_marketing_cannot_mutate_inventory_or_bulk_archive(self):
        self.admin_tool_fixture()
        self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(stock=30),4)[0],403)
        self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(aisle='A',rack='R',bin='B'),4)[0],403)
        self.assertEqual(self.tool_post('admin_products.php',{'action':'bulk_archive','product_ids':[1],'expected_versions':{'1':0}},4)[0],403)
        status,result=self.tool_post('admin_products.php',self.catalog_payload(),4);self.assertEqual(status,200,result)

    def test_catalog_bulk_is_atomic_on_conflict_and_archive_retains_history(self):
        self.admin_tool_fixture()
        self.sql('UPDATE products SET version=2 WHERE id=2')
        payload={'action':'bulk_archive','product_ids':[1,2],'expected_versions':{'1':0,'2':0}}
        self.assertEqual(self.tool_post('admin_products.php',payload)[0],409)
        self.assertEqual(self.sql('SELECT status FROM products ORDER BY id'),[('active',),('active',)])
        payload['expected_versions']['2']=2
        self.assertEqual(self.tool_post('admin_products.php',payload)[0],200)
        self.assertEqual(self.sql('SELECT status,stock_quantity FROM products ORDER BY id'),[('archived',10),('archived',10)])

    def test_catalog_invalid_values_and_foreign_variant_do_not_save(self):
        self.admin_tool_fixture()
        for change in [{'price':-1},{'stock':1.5},{'discount_percent':101},{'sale_ends_at':'2026-02-30T10:00'},{'image':'javascript:alert(1)'},{'variants':[{'stock_quantity':-1}]}]:
            self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(**change))[0],400,change)
        self.sql("INSERT INTO product_variants (id,product_id,stock_quantity) VALUES (55,2,1)")
        self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(variants=[{'id':55,'stock_quantity':1,'attributes':{}}]))[0],409)
        self.assertEqual(self.sql('SELECT version,name FROM products WHERE id=1')[0],(0,'A'))

    def test_category_writes_require_staff_and_rename_reassigns_products(self):
        self.admin_tool_fixture()
        for path in ['create_category.php','update_category.php','delete_category.php']:
            self.assertEqual(self.request('/api/'+path,'POST',{'id':1,'name':'Intrusion'},user=None)[0],401)
            self.assertEqual(self.tool_post(path,{'id':1,'name':'Intrusion'},1)[0],403)
        self.assertEqual(self.tool_post('update_category.php',{'id':1,'name':'Measurement','slug':'measurement','description':'','icon':'','display_order':0})[0],200)
        self.assertEqual(self.sql('SELECT category,version FROM products WHERE id=1')[0],('Measurement',1))
        self.assertEqual(self.tool_post('delete_category.php',{'id':1})[0],409)
        self.assertEqual(self.tool_post('admin_categories.php',{'ordered_ids':[2,1]})[0],200)
        self.assertEqual(self.sql('SELECT id FROM categories ORDER BY display_order'),[(2,),(1,)])
        self.assertEqual(self.tool_post('admin_categories.php',{'ordered_ids':[1,1]})[0],409)

    def test_legacy_fulfilment_shortcuts_cannot_bypass_assignment_and_inspection(self):
        self.admin_tool_fixture()
        self.sql("INSERT INTO orders(id,user_id,status) VALUES(30,1,'processing')")
        for stage in ['received','picked','dispatched']:
            self.assertEqual(self.tool_post('admin_orders.php',{'action':'picker_update','id':30,'stage':stage})[0],410)
            self.assertEqual(self.tool_post('admin_orders.php',{'action':'picker_update','id':30,'stage':stage},6)[0],403)
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'picker_report_missing','id':30,'items':[]})[0],410)
        self.assertEqual(self.sql('SELECT status FROM orders WHERE id=30')[0][0],'processing')

    def test_paid_order_cannot_be_cancelled_or_completed_without_dispatch(self):
        self.admin_tool_fixture()
        self.sql("INSERT INTO orders (id,user_id,status,delivery_method,delivery_otp) VALUES (32,1,'processing','pickup','123456')")
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'update_status','id':'ORD-32','status':'cancelled'})[0],409)
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'update_status','id':'ORD-32','status':'delivered'})[0],409)
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'verify_delivery','id':'ORD-32','otp':'123456'})[0],409)
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'picker_update','id':'ORD-32','stage':'received'},5)[0],403)
        self.assertEqual(self.sql('SELECT status FROM orders WHERE id=32')[0][0],'processing')

    def test_variant_ids_survive_edits_and_handover_requires_matching_code(self):
        self.admin_tool_fixture()
        self.sql("INSERT INTO product_variants (id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES (50,1,'VAR-50','{}',0,2)")
        status,result=self.tool_post('admin_products.php',self.catalog_payload(variants=[{'id':50,'sku':'VAR-50','attributes':{},'price_modifier':2,'stock_quantity':3}]))
        self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT id,stock_quantity FROM product_variants'),[(50,3)])
        self.sql("INSERT INTO orders (id,user_id,status,delivery_method,delivery_otp) VALUES (40,1,'shipped','pickup','123456')")
        self.request('/api/test_handover_store.php','POST',{'order_id':40,'code':'123456'})
        status,result=self.tool_post('admin_orders.php',{'action':'verify_delivery','id':'ORD-40','otp':'000000'})
        self.assertEqual(status,400,result)
        self.assertEqual(self.sql('SELECT status FROM orders WHERE id=40')[0][0],'shipped')
        status,result=self.tool_post('admin_orders.php',{'action':'verify_delivery','id':'ORD-40','otp':'123456'})
        self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT status FROM orders WHERE id=40')[0][0],'delivered')
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'verify_delivery','id':'ORD-40','otp':'123456'})[0],409)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM order_status_logs WHERE order_id=40 AND status_key='delivered'")[0][0],1)

    def test_marketing_archive_bypass_is_rejected_and_hidden_categories_are_private(self):
        self.admin_tool_fixture()
        self.assertEqual(self.tool_post('admin_products.php',{'action':'bulk_status_update','status':'archived','product_ids':[1],'expected_versions':{'1':0}},4)[0],400)
        self.sql('UPDATE categories SET is_active=0 WHERE id=2')
        status,text,_=self.request('/api/get_categories.php',user=None)
        self.assertEqual(status,200,text)
        self.assertEqual([c['id'] for c in json.loads(text)['data']],[1])
        self.assertEqual(self.request('/api/admin_catalog.php',user=1)[0],403)
        self.assertEqual(self.request('/api/admin_orders.php',user=4,role='marketing')[0],403)

    def finance_fixture(self):
        self.admin_tool_fixture()
        for col in ["order_type TEXT DEFAULT 'online'",'cashier_id INTEGER','customer_email TEXT']:
            self.sql('ALTER TABLE orders ADD COLUMN '+col)
        for col in ['created_at TEXT DEFAULT NULL','resolved_at TEXT','resolved_by INTEGER','resolution_note TEXT','customer_action TEXT','customer_notified_at TEXT']:
            self.sql('ALTER TABLE order_missing_items ADD COLUMN '+col)
        self.sql('CREATE TABLE missing_item_confirmations (id INTEGER PRIMARY KEY,report_id INTEGER,order_id INTEGER,user_id INTEGER,proposed_options TEXT,status TEXT,customer_choice TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,confirmed_at TEXT)')
        self.sql('CREATE TABLE admin_operations (operation_key TEXT,operation_type TEXT,actor_id INTEGER,payload_hash TEXT,response_json TEXT,PRIMARY KEY(operation_key,operation_type))')
        self.sql("CREATE TABLE pos_shifts (id INTEGER PRIMARY KEY,cashier_id INTEGER,opened_at TEXT,opening_cash NUMERIC,closed_at TEXT,closing_cash NUMERIC,status TEXT)")
        self.sql('CREATE TABLE pos_ledger (id INTEGER PRIMARY KEY,cashier_id INTEGER,shift_id INTEGER,order_id INTEGER,transaction_type TEXT,payment_method TEXT,amount NUMERIC,reference_key TEXT UNIQUE,note TEXT,metadata TEXT)')
        self.sql('CREATE TABLE refunds (id INTEGER PRIMARY KEY,order_id INTEGER,return_id INTEGER,amount NUMERIC,method TEXT,status TEXT,approved_by INTEGER,note TEXT,request_key TEXT UNIQUE,request_hash TEXT,gateway_request_ref TEXT UNIQUE,gateway_ref TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,processed_at TEXT)')
        self.sql('CREATE TABLE pos_terminal_payments (payment_method TEXT,payment_reference TEXT,order_id INTEGER,PRIMARY KEY(payment_method,payment_reference))')
        self.sql("INSERT INTO orders(id,user_id,total_amount,status,delivery_method,delivered_at,payment_method,payment_reference) VALUES (10,1,150,'delivered','pickup',CURRENT_TIMESTAMP,'paystack','original-payment'),(20,1,200,'processing','pickup',NULL,'paystack','second-payment')")
        self.sql('INSERT INTO order_items(order_id,product_id,quantity,price_at_purchase) VALUES (10,1,2,100),(20,1,2,100)')

    def finance_post(self,path,body,user=2):
        body={'idempotency_key':uuid.uuid4().hex,**body}
        return self.tool_post(path,body,user)

    def received_return(self,**changes):
        body={'action':'create','order_id':10,'reason':'Item physically received','received_confirmed':True,'restock':False,'items':[{'product_id':1,'quantity':1}],**changes}
        status,result=self.finance_post('admin_returns.php',body)
        self.assertEqual(status,200,result)
        return result['data']['return_ids'][0]

    def test_finance_return_receipt_quarantine_and_replay(self):
        self.finance_fixture()
        body={'action':'create','order_id':10,'reason':'Checked resellable item','received_confirmed':True,'restock':True,'items':[{'product_id':1,'quantity':1}],'idempotency_key':uuid.uuid4().hex}
        self.assertEqual(self.tool_post('admin_returns.php',body)[0],200)
        self.assertEqual(self.tool_post('admin_returns.php',body)[0],200)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],11)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_returns')[0][0],1)
        self.received_return()
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],11)
        self.assertEqual(self.finance_post('admin_returns.php',{**body,'items':[{'product_id':1,'quantity':1}],'idempotency_key':uuid.uuid4().hex})[0],409)

    def test_finance_return_requires_delivered_eligible_goods_and_whole_quantities(self):
        self.finance_fixture()
        base={'action':'create','order_id':10,'reason':'Test physical return','received_confirmed':True,'items':[{'product_id':1,'quantity':1}]}
        for changes in [{'order_id':20},{'received_confirmed':False},{'items':[{'product_id':1,'quantity':1.5}]},{'items':[{'product_id':2,'quantity':1}]}]:
            self.assertEqual(self.finance_post('admin_returns.php',{**base,**changes})[0],409,changes)
        self.sql("UPDATE orders SET delivered_at='2000-01-01' WHERE id=10")
        self.assertEqual(self.finance_post('admin_returns.php',base)[0],409)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_returns')[0][0],0)

    def test_finance_pending_approval_restocks_once_and_rejection_has_no_inventory_effect(self):
        self.finance_fixture()
        self.sql("INSERT INTO order_returns(id,order_id,product_id,quantity,status,restock) VALUES (1,10,1,1,'pending',0),(2,10,1,1,'pending',0)")
        approve={'action':'approve','return_id':1,'reason':'Goods received in good condition','received_confirmed':True,'restock':True}
        self.assertEqual(self.finance_post('admin_returns.php',approve)[0],200)
        self.assertEqual(self.finance_post('admin_returns.php',approve)[0],409)
        self.assertEqual(self.finance_post('admin_returns.php',{'action':'reject','return_id':2,'reason':'Wrong item provided'})[0],200)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],11)

    def test_finance_refund_ceiling_uses_paid_discount_and_pending_balance(self):
        self.finance_fixture();self.received_return()
        status,text,_=self.request('/api/admin_refund.php?order_id=10',user=2,role='super')
        self.assertEqual(status,200,text);self.assertEqual(json.loads(text)['data']['refundable'],75)
        self.assertEqual(self.finance_post('admin_refund.php',{'order_id':10,'amount':76,'method':'paystack','note':'Refund approved return'})[0],409)
        body={'order_id':10,'amount':75,'method':'paystack','note':'Refund approved return','idempotency_key':uuid.uuid4().hex}
        status,result=self.tool_post('admin_refund.php',body);self.assertEqual(status,200,result);self.assertEqual(result['data']['status'],'pending')
        self.assertEqual(self.tool_post('admin_refund.php',body)[0],200)
        self.assertEqual((self.site/'refund-calls.log').read_text().count('call'),1)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM refunds')[0][0],1)
        self.assertEqual(self.finance_post('admin_refund.php',{**body,'idempotency_key':uuid.uuid4().hex})[0],409)

    def test_finance_gateway_status_check_uses_exact_refund_without_another_payout(self):
        self.finance_fixture();self.received_return()
        status,result=self.finance_post('admin_refund.php',{'order_id':10,'amount':75,'method':'paystack','note':'Approved return payout'})
        self.assertEqual(status,200,result);rid=result['data']['refund_id']
        status,result=self.tool_post('admin_refund.php',{'action':'reconcile','refund_id':rid})
        self.assertEqual(status,200,result);self.assertEqual(result['data']['status'],'processed')
        self.assertEqual((self.site/'refund-calls.log').read_text().count('call'),1)
        self.assertEqual(self.sql('SELECT status FROM refunds WHERE id=?',(rid,))[0][0],'processed')

    def test_finance_uncertain_gateway_refund_reserves_balance_without_resending(self):
        self.finance_fixture();self.received_return();(self.site/'refund-mode.txt').write_text('uncertain')
        body={'order_id':10,'amount':75,'method':'paystack','note':'Approved return refund','idempotency_key':uuid.uuid4().hex}
        status,result=self.tool_post('admin_refund.php',body);self.assertEqual(status,200,result);self.assertEqual(result['data']['status'],'pending')
        self.assertEqual(self.tool_post('admin_refund.php',body)[0],200)
        self.assertEqual((self.site/'refund-calls.log').read_text().count('call'),1)
        self.assertEqual(self.finance_post('admin_refund.php',{'order_id':10,'amount':1,'method':'store_credit','note':'Invalid loyalty conversion'})[0],409)

    def test_finance_cash_refund_requires_shift_drawer_and_idempotent_ledger(self):
        self.finance_fixture();self.received_return()
        body={'order_id':10,'amount':75,'method':'cash','note':'Physical cash payout','idempotency_key':uuid.uuid4().hex}
        self.assertEqual(self.tool_post('admin_refund.php',body)[0],409)
        self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES (1,2,'open',50)")
        self.assertEqual(self.tool_post('admin_refund.php',body)[0],409)
        self.sql('UPDATE pos_shifts SET opening_cash=100 WHERE id=1')
        self.assertEqual(self.tool_post('admin_refund.php',body)[0],200)
        self.assertEqual(self.tool_post('admin_refund.php',body)[0],200)
        self.assertEqual(self.sql("SELECT COUNT(*),SUM(amount) FROM pos_ledger WHERE transaction_type='refund'")[0],(1,75))

    def test_finance_pos_quote_checks_stock_prices_tax_and_shift(self):
        self.finance_fixture()
        base={'action':'quote','items':[{'id':1,'quantity':1,'price':1}],'discount_amount':10,'notes':'Manager agreed discount','shift_id':1}
        self.assertEqual(self.finance_post('pos_checkout.php',base)[0],409)
        self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES (1,2,'open',100)")
        (self.site/'test-settings.json').write_text(json.dumps({'vatRate':10}))
        status,result=self.finance_post('pos_checkout.php',base);self.assertEqual(status,200,result);self.assertEqual(result['data']['total_cents'],9900)
        self.sql("UPDATE products SET status='inactive' WHERE id=1")
        self.assertEqual(self.finance_post('pos_checkout.php',base)[0],409)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM orders WHERE order_type='pos'")[0][0],0)

    def test_finance_pos_sale_replays_once_and_rejects_forged_total_cash_and_reference(self):
        self.finance_fixture();self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES (1,2,'open',100)")
        base={'action':'sale','items':[{'id':1,'quantity':1}],'discount_amount':0,'notes':'Counter sale','shift_id':1,'payment_method':'cash','cash_received':100,'expected_total_cents':10000,'idempotency_key':uuid.uuid4().hex}
        for change in [{'cash_received':90},{'expected_total_cents':1},{'payment_method':'card_terminal','payment_reference':'','payment_confirmed':True},{'items':[{'id':1,'quantity':0.5}]}]:
            self.assertEqual(self.tool_post('pos_checkout.php',{**base,**change})[0],409,change)
        status,result=self.tool_post('pos_checkout.php',base);self.assertEqual(status,200,result)
        self.assertEqual(self.tool_post('pos_checkout.php',base)[0],200)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],9)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM orders WHERE order_type='pos'")[0][0],1)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM pos_ledger WHERE transaction_type='sale'")[0][0],1)
        self.assertEqual(self.tool_post('pos_checkout.php',{**base,'cash_received':200})[0],409)

    def test_finance_terminal_reference_cannot_record_two_sales(self):
        self.finance_fixture();self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES (1,2,'open',100)")
        sale={'action':'sale','items':[{'id':1,'quantity':1}],'discount_amount':0,'notes':'Paid on card terminal','shift_id':1,'payment_method':'card_terminal','payment_reference':'TERMINAL-123','payment_confirmed':True,'expected_total_cents':10000}
        status,result=self.finance_post('pos_checkout.php',sale);self.assertEqual(status,200,result)
        self.assertEqual(self.finance_post('pos_checkout.php',sale)[0],409)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM orders WHERE order_type='pos'")[0][0],1)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],9)

    def test_finance_explicit_gateway_rejection_is_audited_without_marking_payment_complete(self):
        self.finance_fixture();self.received_return();(self.site/'refund-mode.txt').write_text('reject')
        status,result=self.finance_post('admin_refund.php',{'order_id':10,'amount':75,'method':'paystack','note':'Approved return payout'})
        self.assertEqual(status,200,result);self.assertEqual(result['data']['status'],'failed')
        self.assertEqual(self.sql('SELECT status FROM refunds')[0][0],'failed')
        status,text,_=self.request('/api/admin_refund.php?order_id=10',user=2,role='super')
        self.assertEqual(json.loads(text)['data']['refundable'],75)

    def test_finance_walk_in_invoice_is_available_to_staff_and_not_unrelated_customers(self):
        self.finance_fixture();self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES (1,2,'open',100)")
        status,result=self.finance_post('pos_checkout.php',{'action':'sale','items':[{'id':1,'quantity':1}],'discount_amount':0,'notes':'Walk in cash sale','shift_id':1,'payment_method':'cash','cash_received':100,'expected_total_cents':10000})
        self.assertEqual(status,200,result);id=result['data']['order_id']
        for actor,role in [(2,'super'),(5,'accountant')]:
            status,text,_=self.request('/api/invoice.php?order_id='+str(id),user=actor,role=role)
            self.assertEqual(status,200,text);self.assertIn('Walk-in customer',text)
        self.assertEqual(self.request('/api/invoice.php?order_id='+str(id),user=1)[0],404)

    def test_finance_pos_recovery_finds_recorded_sale_or_blocks_late_unrecorded_attempt(self):
        self.finance_fixture();self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES (1,2,'open',100)")
        key=uuid.uuid4().hex
        status,result=self.tool_post('pos_checkout.php',{'action':'recover','idempotency_key':key})
        self.assertEqual(status,200,result);self.assertTrue(result['data']['cancelled'])
        body={'action':'sale','items':[{'id':1,'quantity':1}],'discount_amount':0,'notes':'Counter sale','shift_id':1,'payment_method':'cash','cash_received':100,'expected_total_cents':10000,'idempotency_key':key}
        self.assertEqual(self.tool_post('pos_checkout.php',body)[0],409)
        body['idempotency_key']=uuid.uuid4().hex
        status,result=self.tool_post('pos_checkout.php',body);self.assertEqual(status,200,result)
        sale=result['data']['order_id']
        status,result=self.tool_post('pos_checkout.php',{'action':'recover','idempotency_key':body['idempotency_key']});self.assertEqual(status,200,result)
        self.assertEqual(result['data']['order_id'],sale)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM orders WHERE order_type='pos'")[0][0],1)

    def test_finance_shift_cash_movement_close_and_retries(self):
        self.finance_fixture()
        opening={'action':'open','opening_cash':100,'idempotency_key':uuid.uuid4().hex}
        status,result=self.tool_post('pos_shift.php',opening);self.assertEqual(status,200,result);shift=result['data']['shift_id']
        self.assertEqual(self.tool_post('pos_shift.php',opening)[0],200)
        movement={'action':'cash_movement','movement_type':'out','shift_id':shift,'amount':20,'reason':'Bank cash transfer','idempotency_key':uuid.uuid4().hex}
        self.assertEqual(self.tool_post('pos_ledger.php',movement)[0],200)
        self.assertEqual(self.tool_post('pos_ledger.php',movement)[0],200)
        status,result=self.finance_post('pos_shift.php',{'action':'close','shift_id':shift,'closing_cash':75});self.assertEqual(status,200,result)
        self.assertEqual((result['data']['expected_cash'],result['data']['variance']),(80,-5))
        self.assertEqual(self.finance_post('pos_ledger.php',{**movement,'idempotency_key':uuid.uuid4().hex})[0],409)
        self.assertEqual(self.finance_post('pos_void.php',{'order_id':10})[0],409)

    def test_finance_missing_choice_never_changes_payment_or_unblocks_dispatch(self):
        self.finance_fixture();self.sql("INSERT INTO order_missing_items(id,order_id,product_id,product_name,qty_missing,reported_by,status) VALUES (1,20,1,'A',1,6,'open')")
        status,result=self.finance_post('admin_missing_items.php',{'id':1,'action':'request_customer_confirmation','note':'Ask customer about missing item'});self.assertEqual(status,200,result)
        cid=self.sql('SELECT id FROM missing_item_confirmations')[0][0]
        status,result=self.tool_post('missing_item_confirmation.php',{'id':cid,'choice':'accept_available'},1);self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT status,customer_action FROM order_missing_items WHERE id=1')[0],('open','accept_available'))
        self.assertEqual(self.sql('SELECT total_amount,status FROM orders WHERE id=20')[0],(200,'processing'))
        self.assertEqual(self.sql('SELECT quantity FROM order_items WHERE order_id=20')[0][0],2)
        status,result=self.finance_post('admin_missing_items.php',{'id':1,'action':'apply_customer_resolution','resolution':'accept_available','note':'Customer confirmed available quantity'});self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT quantity,restock FROM order_returns WHERE order_id=20')[0],(1,0))
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],10)
        status,text,_=self.request('/api/admin_orders.php',user=2,role='super');self.assertEqual(status,200,text)
        order=next(o for o in json.loads(text)['data'] if o['id']=='ORD-20');self.assertEqual(order['items'][0]['qty'],1)

    def test_finance_customer_return_request_is_owned_and_idempotent(self):
        self.finance_fixture()
        body={'order_id':10,'reason':'Customer return request','items':[{'product_id':1,'quantity':1}]}
        self.assertEqual(self.tool_post('customer_return_request.php',body,1)[0],200)
        self.assertEqual(self.tool_post('customer_return_request.php',body,1)[0],200)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_returns')[0][0],1)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM notifications WHERE title='Return request received'")[0][0],2)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],10)
        self.assertEqual(self.tool_post('customer_return_request.php',body,3)[0],409)

    def test_paystack_refund_webhook_matches_exact_reference_and_preserves_final_status(self):
        self.finance_fixture();self.received_return()
        self.sql("CREATE TABLE webhook_events (id INTEGER PRIMARY KEY,event_type TEXT,event_id TEXT UNIQUE,payload TEXT,status TEXT,error_message TEXT,attempts INTEGER DEFAULT 0,processed_at TEXT)")
        self.sql("INSERT INTO refunds(id,order_id,amount,method,status,approved_by,gateway_request_ref) VALUES (7,10,75,'paystack','pending',2,'ec-refund-exact')")
        def event(reference,amount=7500,name='refund.processed'):
            body={'event':name,'data':{'id':9001,'reference':reference,'amount':amount,'currency':'GHS'}}
            signature=hmac.new(b'offline',json.dumps(body).encode(),hashlib.sha512).hexdigest()
            return self.request('/api/paystack_webhook.php','POST',body,user=None,headers={'X-Paystack-Signature':signature})
        self.assertEqual(event('original-payment')[0],200)
        self.assertEqual(self.sql('SELECT status FROM refunds WHERE id=7')[0][0],'pending')
        self.assertEqual(event('ec-refund-exact',7400)[0],200)
        self.assertEqual(self.sql('SELECT status FROM refunds WHERE id=7')[0][0],'pending')
        self.assertEqual(event('ec-refund-exact')[0],200)
        self.assertEqual(self.sql('SELECT status FROM refunds WHERE id=7')[0][0],'processed')
        event('ec-refund-exact',7500,'refund.failed')
        self.assertEqual(self.sql('SELECT status FROM refunds WHERE id=7')[0][0],'processed')

    def test_finance_tools_reject_unprivileged_writes(self):
        self.finance_fixture()
        for endpoint in ['admin_returns.php','admin_refund.php','pos_checkout.php','pos_shift.php','pos_ledger.php','pos_email_receipt.php']:
            self.assertEqual(self.finance_post(endpoint,{'action':'open'},4)[0],403,endpoint)
        self.assertEqual(self.finance_post('admin_missing_items.php',{'id':1,'action':'resolve_found'},6)[0],403)

    def test_paystack_webhook_signature_uses_sha512_and_timestamped_secret(self):
        script="""require $argv[1];$body='{"event":"refund.processed"}';$now=1760000000;$legacy=hash_hmac('sha512',$body,'api-secret');$modern='t='.$now.',v1=whk_test:'.hash_hmac('sha512',$now.'.'.$body,'whsec_test');echo json_encode([validPaystackWebhook($body,'',$legacy,'api-secret','',$now),validPaystackWebhook($body,'',hash_hmac('sha256',$body,'api-secret'),'api-secret','',$now),validPaystackWebhook($body,$modern,'','api-secret','whsec_test',$now),validPaystackWebhook($body,$modern,'','api-secret','whsec_test',$now+301)]);"""
        result=subprocess.run(self.php+['-r',script,str(ROOT/'app/paystack_webhook_security.php')],capture_output=True,text=True,check=True)
        self.assertEqual(json.loads(result.stdout),[True,False,True,False])

    def test_admin_coupon_quote_and_order_use_same_percent(self):
        self.add_coupon()
        status, result = self.coupon_quote()
        self.assertEqual(status, 200, result)
        self.assertEqual(result['data']['discountAmount'], 10)
        order = self.checkout(coupon_code='ADMIN10', discount_amount=10)
        self.assertEqual(self.sql('SELECT total_amount,discount_amount FROM orders WHERE id=?', (order['order_id'],))[0], (90, 10))

    def test_fixed_coupon_cannot_exceed_eligible_total(self):
        self.add_coupon('fixed', 500)
        self.assertEqual(self.coupon_quote()[1]['data']['discountAmount'], 100)

    def test_coupon_restrictions_use_server_categories_and_selected_items(self):
        self.add_coupon()
        self.sql("UPDATE products SET category='Passives' WHERE id=2")
        self.sql("INSERT INTO coupon_categories (coupon_id,category) VALUES (1,'passives')")
        self.assertEqual(self.coupon_quote()[0], 400)
        status, result = self.coupon_quote([{'id': 1, 'quantity': 1}, {'id': 2, 'quantity': 2}])
        self.assertEqual(status, 200, result)
        self.assertEqual(result['data']['discountAmount'], 18)
        self.assertEqual(self.coupon_quote([{'id': 2, 'quantity': 1}])[1]['data']['discountAmount'], 9)

    def test_coupon_product_targeting_and_sale_expiry(self):
        self.add_coupon()
        self.sql('INSERT INTO coupon_products (coupon_id,product_id) VALUES (1,1)')
        self.sql("UPDATE products SET discount_percent=20,sale_ends_at='2099-01-01' WHERE id=1")
        self.assertEqual(self.coupon_quote()[1]['data']['discountAmount'], 8)
        self.sql("UPDATE products SET sale_ends_at='2000-01-01' WHERE id=1")
        self.assertEqual(self.coupon_quote()[1]['data']['discountAmount'], 10)
        self.assertEqual(self.coupon_quote([{'id': 2, 'quantity': 1}])[0], 400)

    def test_coupon_disabled_expired_usage_limit_and_minimum(self):
        self.add_coupon()
        for field, value in [('is_active', 0), ('valid_until', '2000-01-01'), ('max_uses', 0), ('min_spend', 101)]:
            with self.subTest(field=field):
                self.sql('UPDATE coupons SET is_active=1,valid_until=NULL,max_uses=NULL,min_spend=0')
                self.sql('UPDATE coupons SET ' + field + '=?', (value,))
                self.assertEqual(self.coupon_quote()[0], 400)
                status, text, _ = self.request('/api/orders.php', 'POST', {'items': [{'id': 1, 'quantity': 1}], 'delivery_method': 'pickup', 'pickup_location_id': 1, 'coupon_code': 'ADMIN10'})
                self.assertEqual(status, 400, text)

    def coupon_payload(self, **changes):
        payload={'id':1,'code':'ADMIN10','discount_type':'percent','discount_value':10,'min_spend':0,'is_active':1,'scope':'all','expected_version':0,'reason':'Reviewed discount eligibility'}
        payload.update(changes)
        return payload

    def test_coupon_controls_validate_values_and_scope(self):
        self.add_coupon()
        for changes in [{'discount_value':101},{'discount_type':'unknown'},{'discount_value':-1},{'discount_value':'10.123'},{'min_spend':-1},{'max_uses':1.5},{'max_uses':0},{'valid_until':'2026-02-30 12:00:00'},{'code':'A B'},{'is_active':8},{'reason':'short'},{'product_ids':[999],'scope':'selected'},{'scope':'selected'},{'product_ids':[1],'scope':'all'}]:
            status,result=self.tool_post('coupons.php',self.coupon_payload(**changes))
            self.assertEqual(status,400,(changes,result))
        self.assertEqual(self.sql('SELECT admin_version FROM coupons')[0][0],0)

    def test_coupon_targeting_is_preserved_and_concurrent_edits_fail(self):
        self.admin_tool_fixture();self.add_coupon()
        self.sql('INSERT INTO coupon_products (coupon_id,product_id) VALUES (1,1)')
        self.sql("INSERT INTO coupon_categories (coupon_id,category) VALUES (1,'Sensors')")
        status,result=self.tool_post('coupons.php',self.coupon_payload(scope='selected',discount_value=15))
        self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT product_id FROM coupon_products')[0][0],1)
        self.assertEqual(self.sql('SELECT category FROM coupon_categories')[0][0],'Sensors')
        self.assertEqual(self.tool_post('coupons.php',self.coupon_payload(scope='selected',discount_value=20))[0],409)
        self.assertEqual(self.sql('SELECT discount_value,admin_version FROM coupons')[0],(15,1))
        self.assertEqual(self.sql('SELECT COUNT(*) FROM coupon_change_audit')[0][0],1)

    def test_coupon_disable_preserves_usage_and_rejects_deletion(self):
        self.add_coupon();self.sql('UPDATE coupons SET current_uses=5 WHERE id=1')
        self.assertEqual(self.tool_post('coupons.php',self.coupon_payload(max_uses=4))[0],400)
        self.assertEqual(self.tool_post('coupons.php',self.coupon_payload(code='RENAMED'))[0],400)
        status,result=self.tool_post('coupons.php',self.coupon_payload(is_active=0,max_uses=5))
        self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT current_uses,is_active FROM coupons')[0],(5,0))
        self.assertEqual(self.request('/api/coupons.php?id=1','DELETE',user=2)[0],409)
        self.assertEqual(self.coupon_quote()[0],400)

    def test_coupon_create_duplicate_and_audit_failure_are_atomic(self):
        body=self.coupon_payload();del body['id'];del body['expected_version']
        status,result=self.tool_post('coupons.php',body,user=4)
        self.assertEqual(status,200,result)
        self.assertEqual(self.tool_post('coupons.php',body,user=4)[0],409)
        self.sql('DROP TABLE coupon_change_audit')
        self.assertEqual(self.tool_post('coupons.php',self.coupon_payload(discount_value=20))[0],500)
        self.assertEqual(self.sql('SELECT discount_value,admin_version FROM coupons')[0],(10,0))
        for actor in [1,5,6]:self.assertEqual(self.tool_post('coupons.php',body,user=actor)[0],403)

    def test_coupon_quote_rejects_inactive_products(self):
        self.add_coupon();self.sql("UPDATE products SET status='inactive' WHERE id=1")
        self.assertEqual(self.coupon_quote()[0],400)

    def test_coupon_admin_edit_is_committed(self):
        self.add_coupon()
        status, text, _ = self.request('/api/coupons.php', 'POST', {'id': 1, 'code': 'ADMIN10', 'discount_type': 'fixed', 'discount_value': 25, 'is_active': 1, 'product_ids': [1], 'expected_version':0,'scope':'selected','reason':'Reviewed revised offer'}, user=2, role='super')
        self.assertEqual(status, 200, text)
        self.assertEqual(self.coupon_quote()[1]['data']['discountAmount'], 25)
        self.assertEqual(self.sql('SELECT product_id FROM coupon_products WHERE coupon_id=1')[0][0], 1)

    def test_admin_card_disable_is_enforced_by_checkout(self):
        (self.site / 'test-settings.json').write_text(json.dumps({'allowCardPayment': False}))
        status, text, _ = self.request('/api/orders.php', 'POST', {'items': [{'id': 1, 'quantity': 1}], 'delivery_method': 'pickup', 'pickup_location_id': 1, 'payment_method': 'card'})
        self.assertEqual(status, 400, text)
        self.checkout(payment_method='momo')

    def test_admin_vat_and_loyalty_change_server_totals(self):
        (self.site / 'test-settings.json').write_text(json.dumps({'vatRate': 15, 'integrityDiscountThreshold': 100, 'integrityDiscountPct': 10}))
        first = self.checkout()
        self.assertEqual(self.sql('SELECT total_amount FROM orders WHERE id=?', (first['order_id'],))[0][0], 115)
        self.sql('UPDATE users SET loyalty_points=100 WHERE id=1')
        second = self.checkout(discount_amount=10)
        self.assertEqual(float(self.sql('SELECT total_amount FROM orders WHERE id=?', (second['order_id'],))[0][0]), 103.5)

    def test_loyalty_deduction_cannot_overdraw_points_and_rolls_back_order(self):
        (self.site / 'test-settings.json').write_text(json.dumps({'integrityDiscountThreshold': 1, 'integrityDiscountPct': 100}))
        self.sql('UPDATE users SET loyalty_points=5 WHERE id=1')
        status, text, _ = self.request('/api/orders.php', 'POST', {
            'items': [{'id': 1, 'quantity': 1}], 'delivery_method': 'pickup',
            'pickup_location_id': 1, 'discount_amount': 100})
        self.assertEqual(status, 400, text)
        self.assertEqual(self.sql('SELECT loyalty_points FROM users WHERE id=1')[0][0], 5)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM orders')[0][0], 0)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_items')[0][0], 0)

    def test_admin_delivery_disable_and_minimum_are_enforced(self):
        for settings in [{'allowDoorToDoorDelivery': 'false'}, {'doorToDoorThreshold': 500}]:
            (self.site / 'test-settings.json').write_text(json.dumps(settings))
            status, text, _ = self.request('/api/orders.php', 'POST', {'items': [{'id': 1, 'quantity': 1}], 'delivery_method': 'door_to_door', 'shipping_region': 'Greater Accra'})
            self.assertEqual(status, 400, text)
        self.checkout()

    def test_router_blocks_source_and_environment_traversal(self):
        for path in ['/%2e%2e/app/.env', '/admin/%2e%2e/%2e%2e/app/security.php', '/..%5capp%5c.env']:
            with self.subTest(path=path):
                status, body, _ = self.request(path, user=None)
                self.assertEqual(status, 404, body[:100])

    def test_router_does_not_execute_internal_or_include_data_files(self):
        for path in ['/api/email/EmailEngine.php', '/api/schema.sql', '/api/.htaccess', '/app/config.php', '/tools/session_maintenance.php', '/composer.lock', '/deploy/staging/compose.yaml']:
            with self.subTest(path=path):
                self.assertEqual(self.request(path, user=None)[0], 404)

    def test_router_preserves_spa_and_static_routes(self):
        for path in ['/assets/Transactions-obsolete.js','/admin/assets/missing.css']:
            status, body, headers = self.request(path, user=None)
            self.assertEqual(status,404)
            self.assertNotIn('OFFLINE',body)
        for path, content in [('/shop', 'OFFLINE STOREFRONT'), ('/admin/orders', 'OFFLINE ADMIN'), ('/app.js', 'console.log')]:
            status, body, _ = self.request(path, user=None)
            self.assertEqual(status, 200)
            self.assertIn(content, body)

    def test_customers_cannot_read_staff_batch_resources(self):
        status, body, _ = self.request('/api/batch.php', 'POST', {'resources': ['users', 'staff_users', 'admin_messages', 'backups']})
        self.assertEqual(status, 403, body)

    def homepage_media_fixture(self):
        if ARGS.mysql_client:self.skipTest('Homepage media fixture uses disposable SQLite; native schema checks are separate.')
        self.sql("CREATE TABLE slider_images (id INTEGER PRIMARY KEY,media_format_version INTEGER DEFAULT 0,image_url TEXT,title TEXT,subtitle TEXT,button_text TEXT,button_link TEXT,text_position TEXT DEFAULT 'left',content_blocks TEXT DEFAULT '[]',display_order INTEGER DEFAULT 0,is_active INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP)")
        self.sql("CREATE TABLE partners (id INTEGER PRIMARY KEY,media_format_version INTEGER DEFAULT 0,name TEXT,logo_url TEXT,display_order INTEGER DEFAULT 0,is_active INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP)")
        self.sql("CREATE TABLE homepage_media_collections (kind TEXT PRIMARY KEY,version INTEGER DEFAULT 0)")
        self.sql("INSERT INTO homepage_media_collections(kind) VALUES('hero'),('partners')")
        self.sql("CREATE TABLE homepage_media_operations (operation_key TEXT PRIMARY KEY,actor_id INTEGER,request_hash TEXT,result_json TEXT)")
        self.sql("CREATE TABLE admin_audit_logs(id INTEGER PRIMARY KEY,actor_user_id INTEGER,actor_role TEXT,action TEXT,entity_type TEXT,entity_id TEXT,changes_json TEXT)")
        (self.site/'app/cache.php').write_text("<?php function eh_cache_delete($key,$group=null){file_put_contents(dirname(__DIR__).'/cache-calls.log',$key.PHP_EOL,FILE_APPEND);} function eh_cache_get($key,$group=null){return false;} function eh_cache_set(...$args){return true;}")
        (self.site/'cache-calls.log').write_text('')

    def hero_body(self,**changes):
        return {'action':'save','expected_version':0,'operation_key':'fixture-media-operation-001','reviewed':True,'reason':'Review new homepage collection slide','image_url':'https://example.invalid/sensor.webp','title':'Explore sensors','subtitle':'Components for your next project','button_text':'Browse sensors','button_link':'/shop?category=Sensors','is_active':False,**changes}

    def test_homepage_media_roles_validation_and_retired_destructive_actions(self):
        self.homepage_media_fixture()
        for endpoint in ['admin_slider.php','admin_partners.php']:
            for actor in [1,5,6]:self.assertEqual(self.request('/api/'+endpoint,user=actor)[0],403)
        for changes in [{'title':''},{'reviewed':False},{'reason':'x'},{'image_url':'javascript:alert(1)'},{'image_url':'//evil.invalid/a.png'},{'image_url':'uploads/../../app/config.php'},{'image_url':'uploads/slider/missing.png'},{'button_link':'javascript:alert(1)'},{'button_link':'//evil.invalid'},{'button_link':'https://user:pass@example.invalid/'},{'button_text':''},{'is_active':1},{'subtitle':'x'*256}]:
            with self.subTest(changes=changes):self.assertEqual(self.tool_post('admin_slider.php',self.hero_body(**changes),user=4)[0],400)
        for action in ['delete','upload','create','update']:self.assertEqual(self.tool_post('admin_slider.php',{'action':action,'id':1},user=4)[0],400)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM slider_images')[0][0],0)

    def test_homepage_media_draft_publication_replay_and_conflicts(self):
        self.homepage_media_fixture();body=self.hero_body()
        status,result=self.tool_post('admin_slider.php',body,user=4);self.assertEqual(status,200,result)
        self.assertEqual(json.loads(self.request('/api/get_hero_slides.php',user=None)[1])['data'],[])
        for _ in range(2):self.assertEqual(self.tool_post('admin_slider.php',body,user=4)[0],200)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM slider_images')[0][0],1)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM admin_audit_logs')[0][0],1)
        self.assertEqual(self.tool_post('admin_slider.php',self.hero_body(title='Changed same key'),user=4)[0],400)
        self.assertEqual(self.tool_post('admin_slider.php',self.hero_body(operation_key='fixture-media-operation-002'),user=3)[0],409)
        body={'action':'visibility','id':1,'is_active':True,'expected_version':1,'operation_key':'fixture-media-operation-003','reviewed':True,'reason':'Publish reviewed customer-facing slide'}
        self.assertEqual(self.tool_post('admin_slider.php',body,user=3)[0],200)
        public=json.loads(self.request('/api/get_hero_slides.php',user=None)[1])['data'];self.assertEqual(len(public),1);self.assertNotIn('is_active',public[0]);self.assertNotIn('operation_key',public[0]);self.assertEqual(public[0]['title'],'Explore sensors')
        self.assertIn('homepage_boot_media_v1',(self.site/'cache-calls.log').read_text())
        self.assertEqual(self.tool_post('admin_slider.php',{**body,'is_active':False,'operation_key':'fixture-media-operation-004'},user=3)[0],409)
        self.assertEqual(self.sql('SELECT is_active FROM slider_images')[0][0],1)

    def test_homepage_media_order_is_complete_versioned_and_preserves_legacy_blocks(self):
        self.homepage_media_fixture()
        legacy=json.dumps([{'type':'heading','text':'Legacy content','color':'#ffffff'}])
        self.sql("INSERT INTO slider_images(id,image_url,title,is_active,content_blocks) VALUES(1,'https://example.invalid/one.webp','First',1,?),(2,'https://example.invalid/two.webp','Second',0,'[]')",(legacy,))
        body={'action':'reorder','expected_version':0,'ids':[2,1],'operation_key':'fixture-media-order-00001','reviewed':True,'reason':'Prioritize the second slide in this collection'}
        self.assertEqual(self.tool_post('admin_slider.php',{**body,'ids':[1,1]},user=2)[0],400)
        self.assertEqual(self.tool_post('admin_slider.php',{**body,'ids':[1]},user=2)[0],400)
        self.assertEqual(self.tool_post('admin_slider.php',body,user=2)[0],200)
        self.assertEqual(self.sql('SELECT id FROM slider_images ORDER BY display_order'),[(2,),(1,)])
        self.assertEqual(self.sql('SELECT content_blocks,is_active FROM slider_images WHERE id=1')[0],(legacy,1))
        self.assertEqual(self.tool_post('admin_slider.php',{**body,'operation_key':'fixture-media-order-00002'},user=2)[0],409)
        self.assertEqual(self.tool_post('admin_slider.php',self.hero_body(id=1,expected_version=1,operation_key='fixture-media-edit-000001',text_position='right',content_blocks=[{'type':'cta','link':'javascript:alert(1)'}]),user=2)[0],200)
        self.assertEqual(self.sql('SELECT content_blocks,text_position FROM slider_images WHERE id=1')[0],('[]','left'))

    def test_homepage_media_upload_is_validated_retained_and_rolls_back_new_files(self):
        self.homepage_media_fixture()
        png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
        invalid='data:image/png;base64,'+base64.b64encode(b'<script>not an image</script>').decode()
        self.assertEqual(self.tool_post('admin_slider.php',self.hero_body(image_url=invalid))[0],400)
        status,result=self.tool_post('admin_slider.php',self.hero_body(image_url=png));self.assertEqual(status,200,result)
        first=self.sql('SELECT image_url FROM slider_images WHERE id=1')[0][0];self.assertTrue((self.site/'api'/first).is_file())
        body=self.hero_body(id=1,image_url=png,expected_version=1,operation_key='fixture-media-upload-002')
        self.assertEqual(self.tool_post('admin_slider.php',body)[0],200)
        second=self.sql('SELECT image_url FROM slider_images WHERE id=1')[0][0];self.assertNotEqual(first,second);self.assertTrue((self.site/'api'/first).is_file());self.assertTrue((self.site/'api'/second).is_file())
        oversized=self.site/'api/uploads/slider/oversized.png';oversized.write_bytes(base64.b64decode(png.split(',')[1])+b'0'*(5*1024*1024))
        self.assertEqual(self.tool_post('admin_slider.php',self.hero_body(image_url='uploads/slider/oversized.png',expected_version=2,operation_key='fixture-media-upload-large'))[0],400)
        files=set((self.site/'api/uploads/slider').iterdir());self.sql('DROP TABLE admin_audit_logs')
        self.assertEqual(self.tool_post('admin_slider.php',self.hero_body(image_url=png,expected_version=2,operation_key='fixture-media-upload-003'))[0],500)
        self.assertEqual(set((self.site/'api/uploads/slider').iterdir()),files)
        self.assertEqual(self.sql("SELECT version FROM homepage_media_collections WHERE kind='hero'")[0][0],2)

    def test_homepage_partner_publication_and_unsafe_legacy_links(self):
        self.homepage_media_fixture()
        partner={'action':'save','expected_version':0,'operation_key':'fixture-partner-save-001','reviewed':True,'reason':'Add approved partner identity','name':'Partner one','logo_url':'https://example.invalid/logo.png','is_active':True}
        self.assertEqual(self.tool_post('admin_partners.php',{**partner,'logo_url':'https://example.invalid/video.mp4'},user=4)[0],400)
        self.assertEqual(self.tool_post('admin_partners.php',partner,user=4)[0],200)
        rows=json.loads(self.request('/api/get_partners.php',user=None)[1])['data'];self.assertEqual(rows[0]['name'],'Partner one');self.assertNotIn('is_active',rows[0])
        blocks=json.dumps([{'type':'cta','text':'Unsafe','link':'javascript:alert(1)','fontSize':'url(evil)','color':[],'left':999}])
        self.sql("INSERT INTO slider_images(id,image_url,title,button_link,is_active,content_blocks) VALUES(1,'https://example.invalid/hero.png','Safe title','javascript:alert(1)',1,?)",(blocks,))
        row=json.loads(self.request('/api/get_hero_slides.php',user=None)[1])['data'][0]
        self.assertEqual(row['button_link'],'');block=json.loads(row['content_blocks'])[0];self.assertEqual(block['link'],'');self.assertEqual(block['left'],100);self.assertEqual(block['fontSize'],'16px');self.assertEqual(block['color'],'#ffffff')
        self.sql("UPDATE slider_images SET title='Legacy &amp; sensors' WHERE id=1")
        public=json.loads(self.request('/api/get_hero_slides.php',user=None)[1])['data'][0];self.assertEqual(public['title'],'Legacy & sensors');self.assertNotIn('media_format_version',public)
        self.assertEqual(self.tool_post('admin_slider.php',self.hero_body(id=1,is_active=True,title='Literal &amp; example'))[0],200)
        self.assertEqual(json.loads(self.request('/api/get_hero_slides.php',user=None)[1])['data'][0]['title'],'Literal &amp; example')


    def review_pickup_fixture(self):
        if ARGS.mysql_client:self.skipTest('Fixture uses disposable SQLite; native migration checked separately.')
        self.sql('ALTER TABLE products ADD COLUMN rating NUMERIC DEFAULT 0')
        self.sql("CREATE TABLE product_reviews (id INTEGER PRIMARY KEY,user_id INTEGER,product_id INTEGER,rating INTEGER,comment TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,is_hidden INTEGER DEFAULT 0)")
        self.sql('CREATE TABLE product_review_images(id VARCHAR(32) PRIMARY KEY,review_id INTEGER,filename VARCHAR(40),position INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP)')
        self.sql("INSERT INTO product_reviews(id,user_id,product_id,rating,comment) VALUES (1,1,1,5,'Useful sensor'),(2,1,1,1,'Poor packaging')")
        self.sql("CREATE TABLE admin_audit_logs(id INTEGER PRIMARY KEY,actor_user_id INTEGER,actor_role TEXT,action TEXT,entity_type TEXT,entity_id TEXT,changes_json TEXT)")
        for key,kind in {'admin_version':'INTEGER DEFAULT 0','latitude':'NUMERIC','longitude':'NUMERIC','contact_person':'TEXT','contact_phone':'TEXT','pickup_instructions':'TEXT','what_to_bring':'TEXT','id_requirements':'TEXT','pickup_deadline_days':'INTEGER DEFAULT 7','creation_key':'TEXT','creation_hash':'TEXT'}.items():self.sql(f'ALTER TABLE pickup_locations ADD COLUMN {key} {kind}')
        self.sql('CREATE UNIQUE INDEX pickup_creation_key ON pickup_locations(creation_key)')
        self.sql('CREATE TABLE reservations (id INTEGER PRIMARY KEY,pickup_location_id INTEGER)')

    def test_review_moderation_permissions_versions_and_public_rating(self):
        self.review_pickup_fixture()
        for actor in [1,4,6]:self.assertEqual(self.request('/api/admin_reviews.php',user=actor)[0],403)
        rows=json.loads(self.request('/api/admin_reviews.php',user=5)[1])['data']['items']
        row=next(r for r in rows if r['id']==1)
        body={'action':'hide','reviewed':True,'id':1,'expected_version':row['version'],'reason':'Contains unrelated personal information'}
        self.assertEqual(self.tool_post('admin_reviews.php',body,user=5)[0],403)
        self.assertEqual(self.tool_post('admin_reviews.php',{**body,'reason':''})[0],400)
        status,result=self.tool_post('admin_reviews.php',body,user=3);self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT rating FROM products WHERE id=1')[0][0],1)
        public=json.loads(self.request('/api/reviews.php?product_id=1',user=None)[1])['data']
        self.assertEqual(public['total_reviews'],1);self.assertEqual(public['reviews'][0]['id'],2)
        self.assertEqual(self.tool_post('admin_reviews.php',body,user=3)[0],409)
        row=json.loads(self.request('/api/admin_reviews.php?visibility=hidden',user=3)[1])['data']['items'][0]
        self.assertEqual(self.tool_post('admin_reviews.php',{**body,'action':'restore','expected_version':row['version']},user=3)[0],200)
        self.assertEqual(self.sql('SELECT rating FROM products WHERE id=1')[0][0],3)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM admin_audit_logs')[0][0],2)

    def test_review_moderation_audit_failure_is_atomic(self):
        self.review_pickup_fixture()
        row=json.loads(self.request('/api/admin_reviews.php',user=2)[1])['data']['items'][0]
        self.sql('DROP TABLE admin_audit_logs')
        self.assertEqual(self.tool_post('admin_reviews.php',{'action':'hide','reviewed':True,'id':row['id'],'expected_version':row['version'],'reason':'Reviewed moderation action'})[0],500)
        self.assertEqual(self.sql('SELECT SUM(is_hidden) FROM product_reviews')[0][0],0)

    def pickup_body(self,**changes):
        return {'action':'create','reviewed':True,'name':'North collection','address':'12 Test Road','city':'Accra','fee':'5.25','latitude':'5.6','longitude':'-0.2','contact_person':'Desk','contact_phone':'0240000000','pickup_instructions':'Bring order code','what_to_bring':'Order code','id_requirements':'Photo ID','pickup_deadline_days':7,'is_active':True,'reason':'Add reviewed collection location','creation_key':'fixture-pickup-creation-001',**changes}

    def test_pickup_review_validation_versions_replay_and_deactivation(self):
        self.review_pickup_fixture()
        for actor in [1,3,4,5,6]:self.assertEqual(self.tool_post('admin_pickup_locations.php',self.pickup_body(),user=actor)[0],403)
        for changes in [{'reviewed':False},{'fee':'oops'},{'fee':-1},{'fee':'1.001'},{'latitude':91},{'longitude':''},{'pickup_deadline_days':0},{'is_active':'false'},{'reason':'x'}]:
            self.assertEqual(self.tool_post('admin_pickup_locations.php',self.pickup_body(**changes))[0],400)
        status,result=self.tool_post('admin_pickup_locations.php',self.pickup_body());self.assertEqual(status,200,result);location=result['data']['id']
        self.assertEqual(self.tool_post('admin_pickup_locations.php',self.pickup_body())[1]['data']['id'],location)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM pickup_locations')[0][0],2)
        body=self.pickup_body(action='update',id=location,expected_version=0,is_active=False)
        self.assertEqual(self.tool_post('admin_pickup_locations.php',body)[0],200)
        self.assertEqual(self.tool_post('admin_pickup_locations.php',body)[0],409)
        public=json.loads(self.request('/api/get_pickup_locations.php',user=None)[1])['data']
        self.assertNotIn(location,[r['id'] for r in public])
        self.assertEqual(self.tool_post('admin_pickup_locations.php',{'action':'delete','id':location})[0],400)

    def test_pickup_history_identity_and_audit_are_protected(self):
        self.review_pickup_fixture();self.checkout()
        body=self.pickup_body(action='update',id=1,expected_version=0,name='Moved location')
        self.assertEqual(self.tool_post('admin_pickup_locations.php',body)[0],400)
        self.assertEqual(self.sql('SELECT name FROM pickup_locations WHERE id=1')[0][0],'Test pickup')
        self.sql('DROP TABLE admin_audit_logs')
        self.assertEqual(self.tool_post('admin_pickup_locations.php',self.pickup_body())[0],500)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM pickup_locations')[0][0],1)

    def test_broadcast_explains_opt_outs_and_delivers_to_the_correct_interface(self):
        self.content_fixture()
        self.sql('UPDATE users SET push_notif=0 WHERE id IN (3,5,6)')
        review=self.broadcast_preview(actor=2,channels=['in_app'],role_targets=['customer','super','store_manager','marketing','accountant','picker'])
        summary=review['summary']
        self.assertEqual((summary['matched_users'],summary['eligible_users'],summary['skipped_users']),(6,3,3))
        self.assertEqual(summary['channel_exclusions']['in_app_opted_out'],3)
        self.assertEqual((summary['in_app_storefront'],summary['in_app_workspace']),(1,2))
        for _ in range(2):
            status,result=self.tool_post('admin_broadcast.php',{'action':'queue','id':review['id'],'reviewed':True},user=2)
            self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notifications')[0][0],3)
        for actor,app,expected in [(1,'storefront',1),(2,'admin',1),(4,'admin',1),(2,'storefront',0),(4,'storefront',0),(3,'admin',0),(5,'admin',0),(6,'admin',0)]:
            status,body,_=self.request('/api/get_notifications.php',user=actor,headers={'X-App-ID':app})
            self.assertEqual(status,200,body)
            self.assertEqual(len(json.loads(body)['data']),expected,(actor,app,body))

    def test_in_app_broadcast_is_available_without_queue_worker(self):
        self.content_fixture();review=self.broadcast_preview(channels=['in_app'])
        body={'action':'queue','id':review['id'],'reviewed':True}
        for _ in range(2):
            status,result=self.tool_post('admin_broadcast.php',body,user=4);self.assertEqual(status,200,result);self.assertEqual(result['data']['delivery_state'],'in_app_available')
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notification_queue')[0][0],0)
        inbox=json.loads(self.request('/api/get_notifications.php',headers={'X-App-ID':'storefront'})[1])['data']
        self.assertEqual(len(inbox),1);self.assertEqual(inbox[0]['title'],'New sensor stock')

    def content_fixture(self):
        if ARGS.mysql_client:self.skipTest('Content workflow fixtures target disposable SQLite; hosted checks are read-only.')
        self.sql('ALTER TABLE users ADD COLUMN is_verified INTEGER DEFAULT 1')
        self.sql('ALTER TABLE users ADD COLUMN push_notif INTEGER DEFAULT 1')
        self.sql("UPDATE users SET email='user-'||id||'@example.invalid',phone='+23324000000'||id,email_notif=1,sms_tracking=1")
        self.sql("CREATE TABLE broadcast_reviews (id TEXT PRIMARY KEY,actor_id INTEGER,payload_json TEXT,audience_hash TEXT,summary_json TEXT,status TEXT DEFAULT 'preview',expires_at TEXT,queued_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)")
        self.sql("CREATE TABLE IF NOT EXISTS notification_queue (id INTEGER PRIMARY KEY,type TEXT,recipient TEXT,subject TEXT,message TEXT,payload TEXT,status TEXT DEFAULT 'pending',attempts INTEGER DEFAULT 0,last_error TEXT,scheduled_at TEXT DEFAULT CURRENT_TIMESTAMP,created_at TEXT DEFAULT CURRENT_TIMESTAMP,processed_at TEXT)")
        self.sql("CREATE TABLE cms_pages (id INTEGER PRIMARY KEY,slug TEXT UNIQUE,title TEXT,content TEXT,is_published INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,admin_version INTEGER DEFAULT 0,draft_title TEXT,draft_slug TEXT,draft_content TEXT)")
        self.sql("CREATE TABLE cms_revisions (id INTEGER PRIMARY KEY,page_id INTEGER,actor_id INTEGER,action TEXT,reason TEXT,snapshot_json TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)")
        self.sql("INSERT INTO cms_pages (id,slug,title,content,is_published) VALUES (1,'privacy-policy','Privacy','<p>Live policy</p>',1),(2,'help-guide','Help guide','<p>Live help</p>',1)")
        self.sql("CREATE TABLE system_logs (id INTEGER PRIMARY KEY,level TEXT,source TEXT,method_uri TEXT,ip TEXT,user_id INTEGER,message TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)")
        (self.site/'api/test_broadcast_eligibility.php').write_text("<?php require __DIR__.'/../app/db.php';requireRole('super',$pdo);require __DIR__.'/../app/admin_broadcast_workflow.php';$row=$pdo->query('SELECT * FROM notification_queue ORDER BY id LIMIT 1')->fetch();sendResponse(true,'Eligibility',broadcastJobEligible($pdo,$row));")

    def broadcast_preview(self,**changes):
        body={'action':'preview','title':'New sensor stock','message':'Visit our store for updated products.','channels':['email'],'role_targets':['customer'],'target':'all'}
        actor=changes.pop('actor',4);body.update(changes)
        status,result=self.tool_post('admin_broadcast.php',body,user=actor)
        self.assertEqual(status,200,result);return result['data']

    def cms_draft(self,**changes):
        body={'action':'save_draft','id':1,'expected_version':0,'title':'Updated policy','slug':'privacy-policy','content':'<p>Reviewed policy</p>','reason':'Review policy wording changes'}
        body.update(changes);return body

    def test_broadcast_channels_require_real_provider_configuration(self):
        self.content_fixture();flag=self.site/'providers-disabled.flag';flag.write_text('disabled')
        try:
            data=json.loads(self.request('/api/admin_broadcast.php',user=4)[1])['data'];self.assertEqual(data['channels'],{'in_app':True,'email':False,'sms':False})
            status,result=self.tool_post('admin_broadcast.php',{'action':'preview','title':'Offer','message':'Details','role_targets':['customer'],'channels':['sms']},user=4)
            self.assertEqual(status,400,result);self.assertEqual(self.sql('SELECT COUNT(*) FROM notification_queue')[0][0],0)
        finally:flag.unlink()

    def test_broadcast_preview_requires_channels_and_role_authority(self):
        self.content_fixture()
        for changes in [{'channels':[]},{'role_targets':['super']},{'title':'Bad\r\nHeader'},{'target':'forged'},{'channels':['push']}]:
            body={'action':'preview','title':'Offer','message':'Details','role_targets':['customer'],'channels':['email'],**changes}
            self.assertEqual(self.tool_post('admin_broadcast.php',body,user=4)[0],400)
        for actor in [1,5,6]:self.assertEqual(self.tool_post('admin_broadcast.php',{'action':'preview'},user=actor)[0],403)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notifications')[0][0],0)

    def test_broadcast_queue_is_reviewed_atomic_and_idempotent(self):
        self.content_fixture();review=self.broadcast_preview(channels=['email','sms'])
        self.assertEqual(review['summary']['in_app'],0)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notification_queue')[0][0],0)
        body={'action':'queue','id':review['id'],'reviewed':True}
        self.assertEqual(self.tool_post('admin_broadcast.php',{**body,'reviewed':False},user=4)[0],400)
        for _ in range(2):
            status,result=self.tool_post('admin_broadcast.php',body,user=4);self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notification_queue')[0][0],2)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notifications')[0][0],0)
        self.assertEqual(self.tool_post('admin_broadcast.php',body,user=3)[0],404)
        self.assertEqual(json.loads(self.sql('SELECT payload FROM notification_queue LIMIT 1')[0][0])['user_id'],1)

    def test_broadcast_audience_changes_expiry_and_opt_out_are_checked(self):
        self.content_fixture();review=self.broadcast_preview(channels=['in_app','email'])
        self.sql('UPDATE users SET email_notif=0 WHERE id=1')
        self.assertEqual(self.tool_post('admin_broadcast.php',{'action':'queue','id':review['id'],'reviewed':True},user=4)[0],409)
        review=self.broadcast_preview(channels=['in_app'])
        self.sql("UPDATE broadcast_reviews SET expires_at=datetime('now','-1 minute') WHERE id=?",(review['id'],))
        self.assertEqual(self.tool_post('admin_broadcast.php',{'action':'queue','id':review['id'],'reviewed':True},user=4)[0],409)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notifications')[0][0],0)
        self.sql('UPDATE users SET push_notif=0 WHERE id=1')
        self.assertEqual(self.tool_post('admin_broadcast.php',{'action':'preview','title':'Offer','message':'Details','role_targets':['customer'],'channels':['in_app']},user=4)[0],400)

    def test_broadcast_queue_rolls_back_partial_channels_and_rechecks_worker_eligibility(self):
        self.content_fixture();review=self.broadcast_preview(channels=['in_app','email'])
        self.sql('DROP TABLE notification_queue')
        self.assertEqual(self.tool_post('admin_broadcast.php',{'action':'queue','id':review['id'],'reviewed':True},user=4)[0],500)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notifications')[0][0],0)
        self.assertEqual(self.sql('SELECT status FROM broadcast_reviews')[0][0],'preview')

    def test_broadcast_delivery_reports_are_scoped_and_never_claim_delivered(self):
        self.content_fixture();review=self.broadcast_preview();self.tool_post('admin_broadcast.php',{'action':'queue','id':review['id'],'reviewed':True},user=4)
        self.assertTrue(json.loads(self.request('/api/test_broadcast_eligibility.php',user=2)[1])['data'])
        self.sql('UPDATE users SET email_notif=0 WHERE id=1')
        self.assertFalse(json.loads(self.request('/api/test_broadcast_eligibility.php',user=2)[1])['data'])
        self.sql("UPDATE notification_queue SET status='sent'")
        data=json.loads(self.request('/api/admin_delivery_analytics.php',user=4)[1])['data']
        self.assertEqual(data['by_channel']['email']['sent'],1);self.assertNotIn('delivered',data['by_channel']['email'])
        self.assertFalse(data['provider_delivery_tracked'])
        self.assertEqual(self.tool_post('admin_notification_queue.php',{'action':'retry_failed'})[0],409)
        self.assertEqual(self.request('/api/admin_notification_queue.php',user=4)[0],403)

    def test_delivery_inspection_does_not_disclose_staff_jobs_to_managers(self):
        self.content_fixture()
        self.sql("INSERT INTO notification_queue (type,recipient,subject,message,payload,status) VALUES ('email','private@example.invalid','Staff private','hidden',?,'failed')",(json.dumps({'broadcast':True,'audience_role':'super','user_id':2}),))
        self.assertEqual(json.loads(self.request('/api/admin_notification_queue.php',user=3)[1])['data'],[])
        data=json.loads(self.request('/api/admin_notification_queue.php',user=2)[1])['data'];self.assertEqual(len(data),1);self.assertNotIn('payload',data[0])

    def test_cms_draft_does_not_change_live_page_and_publish_is_reviewed(self):
        self.content_fixture();status,result=self.tool_post('cms.php',self.cms_draft());self.assertEqual(status,200,result)
        live=json.loads(self.request('/api/cms.php?slug=privacy-policy',user=None)[1])['data'];self.assertEqual(live['content'],'<p>Live policy</p>');self.assertEqual(live['is_published'],1);self.assertNotIn('draft_content',live)
        body={'action':'publish','id':1,'expected_version':1,'reason':'Approved policy publication','reviewed':True}
        self.assertEqual(self.tool_post('cms.php',{**body,'reviewed':False})[0],400)
        status,result=self.tool_post('cms.php',body);self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT content,draft_content,admin_version FROM cms_pages WHERE id=1')[0],('<p>Reviewed policy</p>',None,2))
        self.assertEqual(self.tool_post('cms.php',body)[0],409)

    def test_cms_audit_failure_rolls_back_draft(self):
        self.content_fixture();self.sql('DROP TABLE cms_revisions')
        self.assertEqual(self.tool_post('cms.php',self.cms_draft())[0],500)
        self.assertEqual(self.sql('SELECT draft_content,admin_version FROM cms_pages WHERE id=1')[0],(None,0))

    def test_cms_sanitizer_removes_active_content_and_unsafe_urls(self):
        self.content_fixture();html='<p onclick="evil()">Safe</p><script>alert(1)</script><img src="javascript:alert(1)" onerror="evil()"><a href="java&#x73;cript:alert(1)">Unsafe</a><iframe src="https://evil.invalid/"></iframe><svg><script>x</script></svg><a href="https://example.invalid/">Link</a>'
        status,result=self.tool_post('cms.php',self.cms_draft(content=html));self.assertEqual(status,200,result)
        content=self.sql('SELECT draft_content FROM cms_pages WHERE id=1')[0][0]
        for value in ['onclick','onerror','javascript','<script','<svg','evil.invalid']:self.assertNotIn(value,content)
        self.assertIn('https://example.invalid/',content)

    def test_cms_policy_protection_conflicts_and_revision_restore(self):
        self.content_fixture()
        self.assertEqual(self.tool_post('cms.php',self.cms_draft(slug='renamed'))[0],400)
        self.assertEqual(self.tool_post('cms.php',{'action':'unpublish','id':1,'expected_version':0,'reason':'Take policy offline','reviewed':True})[0],400)
        self.assertEqual(self.request('/api/cms.php?id=1','DELETE',user=2)[0],409)
        self.tool_post('cms.php',self.cms_draft())
        self.assertEqual(self.tool_post('cms.php',self.cms_draft())[0],409)
        revision=self.sql('SELECT id FROM cms_revisions WHERE page_id=1')[0][0]
        status,result=self.tool_post('cms.php',{'action':'restore_draft','id':1,'expected_version':1,'reason':'Restore earlier wording','revision_id':revision});self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT draft_content,content FROM cms_pages WHERE id=1')[0],('<p>Live policy</p>','<p>Live policy</p>'))
        for actor in [1,4,5,6]:self.assertEqual(self.tool_post('cms.php',self.cms_draft(),user=actor)[0],403)

    def test_backup_cli_failure_removes_private_connection_file(self):
        with tempfile.TemporaryDirectory(prefix='offline-backup-') as directory:
            target=Path(directory);(target/'tools').mkdir();(target/'app').mkdir();(target/'api').mkdir();(target/'temp').mkdir()
            shutil.copy2(ROOT/'tools/backup_database.php',target/'tools/backup_database.php');shutil.copy2(ROOT/'app/http.php',target/'app/http.php')
            (target/'app/config.php').write_text("<?php return ['DB_HOST'=>'offline.invalid','DB_USER'=>'synthetic','DB_PASS'=>'offline-sentinel-secret','DB_NAME'=>'synthetic'];")
            env=os.environ.copy();env.update(PATH='',TEMP=str(target/'temp'),TMP=str(target/'temp'),TMPDIR=str(target/'temp'))
            result=subprocess.run([str(Path(ARGS.php).resolve()),'-n',str(target/'tools/backup_database.php'),'--create'],cwd=target,env=env,capture_output=True,text=True)
            self.assertNotEqual(result.returncode,0)
            self.assertEqual(list((target/'temp').glob('electrocom-backup-*')),[])
            self.assertNotIn('offline-sentinel-secret',result.stdout+result.stderr)
            self.assertEqual(list((target/'api/backups').glob('*.partial')),[])

    def test_system_logs_are_filtered_redacted_and_not_deletable(self):
        self.content_fixture();self.sql("INSERT INTO system_logs (id,level,source,message,method_uri) VALUES (1,'error','QUEUE','token=secret failure','/api/x.php?token=secret'),(2,'info','AUTH','Session renewed','/api/refresh.php')")
        status,text,_=self.request('/api/super_logs.php?level=error',user=2);self.assertEqual(status,200,text);rows=json.loads(text)['data']['rows'];self.assertEqual(len(rows),1);self.assertNotIn('secret',json.dumps(rows))
        self.assertEqual(self.tool_post('super_logs.php',{'action':'clear'})[0],409)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM system_logs')[0][0],2)
        self.assertEqual(self.request('/api/super_logs.php',user=3)[0],403)
        for action in ['restore','delete','create']:self.assertEqual(self.tool_post('super_backup.php',{'action':action})[0],409)

    def pin_fixture(self):
        if ARGS.mysql_client:self.skipTest('PIN HTTP fixtures currently target SQLite; native reads are checked at deployment.')
        def hashed(value):
            return subprocess.run([str(Path(ARGS.php).resolve()),'-n','-r','echo password_hash($argv[1], PASSWORD_DEFAULT);',value],capture_output=True,text=True,check=True).stdout
        self.sql('ALTER TABLE users ADD COLUMN password_hash VARCHAR(255)')
        self.sql('UPDATE users SET password_hash=?',(hashed('OfflinePassword2026!fixture-pepper'),))
        self.sql('UPDATE admin_pin_credentials SET pin_hash=?',(hashed('654321'),))
        return {'action':'setup','pin':'012345','confirm_pin':'012345','password':'OfflinePassword2026!'}

    def test_visitor_statistics_require_staff_interface_and_role(self):
        self.assertEqual(self.request('/api/get_visitor_stats.php',user=None)[0],401)
        self.assertEqual(self.request('/api/get_visitor_stats.php',user=1)[0],403)
        self.assertEqual(self.scoped_request('/api/get_visitor_stats.php',user=2,app='storefront')[0],403)
        self.sql('CREATE TABLE site_analytics(id INTEGER PRIMARY KEY,is_registered INTEGER,last_visit DATETIME)')
        status,text,_=self.request('/api/get_visitor_stats.php',user=2)
        self.assertEqual(status,200,text);self.assertTrue(json.loads(text)['success'])

    def store_session_fixture(self):
        for column in ['ip_address VARCHAR(45)','user_agent TEXT','expires_at DATETIME','last_used_at DATETIME']:
            self.sql('ALTER TABLE refresh_tokens ADD COLUMN '+column)
        cookie='store-family-refresh';digest=hashlib.sha256(cookie.encode()).hexdigest()
        self.sql("INSERT INTO refresh_tokens(user_id,token_hash,expires_at,last_used_at) VALUES(1,?,datetime('now','+7 days'),datetime('now'))",(digest,))
        self.sql("UPDATE storefront_sessions SET refresh_hash=? WHERE id='fixture-store-1'",(digest,))
        return cookie

    def test_interface_host_and_origin_boundaries(self):
        (self.site/'origin-policy.json').write_text(json.dumps({'APP_URL':'https://shop.example.invalid','ADMIN_APP_URL':'https://admin.example.invalid','ALLOWED_ORIGINS':['https://shop.example.invalid','https://admin.example.invalid']}))
        for host,origin,app,expected in [('shop.example.invalid','https://shop.example.invalid','storefront',200),('admin.example.invalid','https://admin.example.invalid','admin',200),('shop.example.invalid','https://shop.example.invalid','admin',403),('admin.example.invalid','https://shop.example.invalid','admin',403),('admin.example.invalid','https://admin.example.invalid','storefront',403)]:
            status,text,_=self.request('/api/test_origin.php?app='+app,user=None,headers={'Host':host,'Origin':origin})
            self.assertEqual(status,expected,text)

    def test_isolated_admin_uses_host_prefixed_cookie_without_legacy_fallback(self):
        setup=self.pin_fixture()
        for column in ['ip_address VARCHAR(45)','user_agent TEXT','expires_at DATETIME','last_used_at DATETIME']:self.sql('ALTER TABLE refresh_tokens ADD COLUMN '+column)
        self.sql("UPDATE users SET email='staff@example.invalid' WHERE id=2")
        (self.site/'origin-policy.json').write_text(json.dumps({'APP_URL':'https://shop.example.invalid','ADMIN_APP_URL':'https://admin.example.invalid'}))
        headers={'Host':'admin.example.invalid','X-App-ID':'admin'}
        status,text,cookies=self.request('/api/login.php','POST',{'email':'staff@example.invalid','password':setup['password']},user=None,headers=headers)
        self.assertEqual(status,200,text)
        cookie=next(v.split(';')[0] for k,v in cookies if k.lower()=='set-cookie' and v.startswith('__Host-ehub_admin_refresh_token='))
        self.assertFalse(any('domain=' in v.lower() for k,v in cookies if k.lower()=='set-cookie'))
        self.assertEqual(self.request('/api/refresh.php','POST',user=None,headers={**headers,'Cookie':cookie.replace('__Host-','')})[0],401)
        self.assertEqual(self.request('/api/refresh.php','POST',user=None,headers={**headers,'Cookie':cookie})[0],200)
        self.assertEqual(self.request('/api/login.php','POST',{},user=None,headers={'Host':'shop.example.invalid','X-App-ID':'admin'})[0],403)

    def test_oauth_state_is_browser_bound_provider_bound_and_single_use(self):
        status,text,headers=self.request('/api/test_oauth_flow.php','POST',{'action':'start'},user=None)
        self.assertEqual(status,200,text)
        cookie=next(v.split(';')[0] for k,v in headers if k.lower()=='set-cookie')
        self.assertTrue(any('SameSite=Lax' in v for k,v in headers if k.lower()=='set-cookie'))
        for data,passed in [({'state':'wrong'},False),({'state':'test-state'},True),({'state':'test-state'},False)]:
            status,text,_=self.request('/api/test_oauth_flow.php','POST',data,user=None,headers={'Cookie':cookie})
            self.assertEqual(json.loads(text)['verifier'],'test-verifier' if passed else None)
        self.request('/api/test_oauth_flow.php','POST',{'action':'start'},user=None,headers={'Cookie':cookie})
        self.assertIsNone(json.loads(self.request('/api/test_oauth_flow.php','POST',{'state':'test-state'},user=None)[1])['verifier'])
        self.assertIsNone(json.loads(self.request('/api/test_oauth_flow.php','POST',{'state':'test-state','provider':'github'},user=None,headers={'Cookie':cookie})[1])['verifier'])

    def test_social_exchange_is_bound_to_the_issuing_browser_and_single_use(self):
        cookie=self.store_session_fixture();code='a'*32
        data={code:{'session_id':'fixture-store-1','token':token(1),'user':{'id':1},'expires_at':int(time.time())+120}}
        (self.site/'api/data').mkdir(exist_ok=True);(self.site/'api/data/social_auth_codes.json').write_text(json.dumps(data))
        self.assertEqual(self.request('/api/social_auth_exchange.php','POST',{'code':code},user=None)[0],400)
        status,text,_=self.request('/api/social_auth_exchange.php','POST',{'code':code},user=None,headers={'Cookie':'ehub_store_refresh_token='+cookie})
        self.assertEqual(status,200,text)
        self.assertEqual(self.request('/api/social_auth_exchange.php','POST',{'code':code},user=None,headers={'Cookie':'ehub_store_refresh_token='+cookie})[0],400)

    def test_store_family_refresh_preserves_idle_and_absolute_deadlines(self):
        cookie=self.store_session_fixture()
        self.sql("UPDATE storefront_sessions SET expires_at=datetime('now','+2 hours'),last_activity_at=datetime('now','-2 hours') WHERE user_id=1")
        before=self.sql('SELECT expires_at,last_activity_at FROM storefront_sessions WHERE user_id=1')[0]
        status,text,headers=self.request('/api/refresh.php','POST',user=None,headers={'X-App-ID':'storefront','Cookie':'ehub_store_refresh_token='+cookie})
        self.assertEqual(status,200,text);data=json.loads(text)['data'];self.assertIn('storefront_session',data)
        self.assertEqual(self.sql('SELECT expires_at,last_activity_at FROM storefront_sessions WHERE user_id=1')[0],before)
        self.assertEqual(self.sql('SELECT expires_at FROM refresh_tokens WHERE is_revoked=0')[0][0],before[0])
        self.assertEqual(self.request('/api/refresh.php','POST',user=None,headers={'X-App-ID':'storefront','Cookie':'ehub_store_refresh_token='+cookie})[0],401)
        self.sql("UPDATE storefront_sessions SET expires_at=datetime('now','-1 second') WHERE user_id=1")
        self.assertEqual(self.request('/api/get_notifications.php',user=None,headers={'X-Session-Token':data['access_token']})[0],401)

    def test_store_family_activity_is_explicit_server_timed_and_cannot_revive_idle_session(self):
        cookie=self.store_session_fixture()
        self.sql("UPDATE storefront_sessions SET last_activity_at=datetime('now','-3 hours') WHERE user_id=1")
        before=self.sql('SELECT last_activity_at FROM storefront_sessions WHERE user_id=1')[0][0]
        self.assertEqual(self.request('/api/get_notifications.php')[0],200)
        self.assertEqual(self.sql('SELECT last_activity_at FROM storefront_sessions WHERE user_id=1')[0][0],before)
        status,text,_=self.request('/api/session_activity.php','POST',{'timestamp':'2099-01-01'})
        self.assertEqual(status,200,text);self.assertLess(json.loads(text)['data']['idle_expires_at'],(time.time()+14410)*1000)
        self.assertEqual(self.request('/api/session_activity.php','POST',{})[0],200,'Same-second activity must remain valid')
        self.sql("UPDATE storefront_sessions SET last_activity_at=datetime('now','-4 hours') WHERE user_id=1")
        for path,method in [('/api/get_notifications.php','GET'),('/api/session_activity.php','POST')]:self.assertEqual(self.request(path,method,{})[0],401)
        self.assertEqual(self.request('/api/refresh.php','POST',user=None,headers={'X-App-ID':'storefront','Cookie':'ehub_store_refresh_token='+cookie})[0],401)

    def test_store_family_logout_revokes_all_access_for_that_session(self):
        cookie=self.store_session_fixture()
        self.assertEqual(self.request('/api/logout.php','POST',headers={'X-App-ID':'storefront','Cookie':'ehub_store_refresh_token='+cookie})[0],200)
        self.assertEqual(self.request('/api/get_notifications.php')[0],401)
        self.assertIsNotNone(self.sql('SELECT revoked_at FROM storefront_sessions WHERE user_id=1')[0][0])

    def test_profile_images_are_decoded_bounded_and_reencoded(self):
        self.sql('ALTER TABLE users ADD COLUMN push_notif INTEGER DEFAULT 1')
        self.sql("ALTER TABLE users ADD COLUMN theme TEXT DEFAULT 'blue'")
        for image in ['data:image/svg+xml;base64,PHN2Zz4=', 'javascript:alert(1)', ['bad'], 'data:image/png;base64,not-a-picture']:
            self.assertEqual(self.request('/api/update_profile.php','POST',{'profileImage':image})[0],400)
        image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
        status,text,_=self.request('/api/update_profile.php','POST',{'profileImage':image})
        self.assertEqual(status,200,text)
        self.assertTrue(self.sql('SELECT profile_image FROM users WHERE id=1')[0][0].startswith('data:image/webp;base64,'))

    def test_php_csrf_session_uses_secure_cookie_attributes(self):
        status,text,headers=self.request('/api/csrf_token.php',user=None)
        self.assertEqual(status,200,text)
        cookie=next(value.lower() for key,value in headers if key.lower()=='set-cookie')
        for flag in ['secure','httponly','samesite=strict']:self.assertIn(flag,cookie)

    def test_admin_password_login_pin_refresh_and_logout_accept_proxy_header_casing(self):
        setup=self.pin_fixture()
        self.sql("UPDATE users SET email='staff@example.invalid' WHERE id=2")
        for column in ['ip_address VARCHAR(45)','user_agent TEXT','expires_at DATETIME','last_used_at DATETIME']:
            self.sql('ALTER TABLE refresh_tokens ADD COLUMN '+column)
        for header in ['X-App-ID','X-App-Id','x-app-id','x-aPp-iD']:
            status,text,cookies=self.request('/api/login.php','POST',{'email':'staff@example.invalid','password':setup['password']},user=None,headers={header:'admin'})
            self.assertEqual(status,200,text)
            data=json.loads(text)['data']
            self.assertIsNotNone(data['admin_session'])
            encoded=data['access_token'].split('.')[1]
            claims=json.loads(base64.urlsafe_b64decode(encoded+'='*(-len(encoded)%4)))
            self.assertEqual(claims['session_app'],'admin');self.assertTrue(claims['admin_sid'])
            auth={'Authorization':'Bearer '+data['access_token'],header:'admin'}
            self.assertEqual(self.request('/api/admin_pin.php',user=None,headers=auth)[0],200)
            cookie=next(value.split(';')[0] for key,value in cookies if key.lower()=='set-cookie' and value.startswith('ehub_admin_refresh_token='))
            status,text,rotated=self.request('/api/refresh.php','POST',user=None,headers={header:'admin','Cookie':cookie})
            self.assertEqual(status,200,text);self.assertIsNotNone(json.loads(text)['data']['admin_session'])
            cookie=next(value.split(';')[0] for key,value in rotated if key.lower()=='set-cookie' and value.startswith('ehub_admin_refresh_token='))
            self.assertEqual(self.request('/api/logout.php','POST',user=None,headers={header:'admin','Cookie':cookie})[0],200)
            self.assertEqual(self.request('/api/admin_pin.php',user=None,headers=auth)[0],401)

    def test_pin_setup_is_mandatory_hashed_and_password_verified(self):
        setup=self.pin_fixture();self.sql('DELETE FROM admin_pin_credentials WHERE user_id=2')
        self.assertEqual(self.request('/api/admin_customers.php',user=2)[0],423)
        status,text,_=self.request('/api/admin_pin.php',user=2)
        self.assertEqual(json.loads(text)['data']['state'],'setup_required')
        self.assertEqual(self.tool_post('admin_pin.php',{**setup,'password':'wrong'})[0],400)
        status,result=self.tool_post('admin_pin.php',setup);self.assertEqual(status,200,result)
        self.assertEqual(result['data']['state'],'unlocked')
        self.assertNotIn('012345',json.dumps(result))
        stored=self.sql('SELECT pin_hash FROM admin_pin_credentials WHERE user_id=2')[0][0]
        self.assertNotEqual(stored,'012345');self.assertTrue(stored.startswith('$'))
        self.assertEqual(self.request('/api/admin_customers.php',user=2)[0],200)

    def test_pin_idle_guard_cannot_be_bypassed_by_headers_or_background_reads(self):
        self.pin_fixture();self.sql("UPDATE admin_pin_sessions SET last_activity_at=datetime('now','-31 minutes') WHERE user_id=2")
        before=self.sql('SELECT last_activity_at,expires_at FROM admin_pin_sessions WHERE user_id=2')[0]
        for headers in [{},{'X-App-ID':'storefront'},{'X-App-ID':'admin','X-Activity':'true'}]:
            self.assertEqual(self.request('/api/admin_customers.php',user=2,headers=headers)[0],423)
        self.assertEqual(self.tool_post('admin_pin.php',{'action':'activity'})[0],423)
        self.assertEqual(self.request('/api/admin_pin.php',user=2)[0],200)
        self.assertEqual(self.sql('SELECT last_activity_at,expires_at FROM admin_pin_sessions WHERE user_id=2')[0],before)
        self.assertEqual(self.tool_post('admin_pin.php',{'action':'unlock','pin':'654321'})[0],200)
        self.assertEqual(self.request('/api/admin_customers.php',user=2)[0],200)

    def test_pin_attempt_limit_is_account_wide_and_has_cooldown(self):
        self.pin_fixture();self.tool_post('admin_pin.php',{'action':'lock'})
        for index in range(5):self.assertEqual(self.tool_post('admin_pin.php',{'action':'unlock','pin':'111111'})[0],429 if index==4 else 400)
        self.assertEqual(self.tool_post('admin_pin.php',{'action':'unlock','pin':'654321'})[0],429)
        self.assertEqual(self.sql('SELECT failed_attempts FROM admin_pin_attempts WHERE user_id=2')[0][0],5)
        self.assertEqual(self.request('/api/admin_customers.php',user=2)[0],423)
        self.sql("UPDATE admin_pin_attempts SET blocked_until=datetime('now','-1 minute') WHERE user_id=2")
        self.assertEqual(self.tool_post('admin_pin.php',{'action':'unlock','pin':'654321'})[0],200)

    def test_pin_change_locks_other_devices_and_old_pin_stops_working(self):
        setup=self.pin_fixture()
        self.sql("INSERT INTO admin_pin_sessions (id,user_id,refresh_hash,created_at,expires_at,last_activity_at,pin_version) SELECT 'other-device',user_id,'other-refresh',created_at,expires_at,last_activity_at,pin_version FROM admin_pin_sessions WHERE user_id=2")
        status,result=self.tool_post('admin_pin.php',{**setup,'action':'change'});self.assertEqual(status,200,result)
        self.assertIsNotNone(self.sql("SELECT locked_at FROM admin_pin_sessions WHERE id='other-device'")[0][0])
        self.tool_post('admin_pin.php',{'action':'lock'})
        self.assertEqual(self.tool_post('admin_pin.php',{'action':'unlock','pin':'654321'})[0],400)
        self.assertEqual(self.tool_post('admin_pin.php',{'action':'unlock','pin':'012345'})[0],200)
        self.assertEqual(self.sql('SELECT version FROM admin_pin_credentials WHERE user_id=2')[0][0],2)

    def test_pin_refresh_rotates_cookie_without_unlocking_or_extending_deadline(self):
        self.pin_fixture()
        for column in ['ip_address VARCHAR(45)','user_agent TEXT','expires_at DATETIME','last_used_at DATETIME']:
            self.sql('ALTER TABLE refresh_tokens ADD COLUMN '+column)
        cookie='offline-pin-refresh';digest=hashlib.sha256(cookie.encode()).hexdigest()
        self.sql("INSERT INTO refresh_tokens (user_id,token_hash,expires_at,last_used_at) VALUES (2,?,datetime('now','+1 day'),datetime('now'))",(digest,))
        self.sql("UPDATE admin_pin_sessions SET refresh_hash=?,last_activity_at=datetime('now','-31 minutes') WHERE user_id=2",(digest,))
        before=self.sql('SELECT last_activity_at,expires_at FROM admin_pin_sessions WHERE user_id=2')[0]
        status,text,headers=self.request('/api/refresh.php','POST',user=None,headers={'Cookie':'ehub_admin_refresh_token='+cookie,'X-App-ID':'admin'})
        self.assertEqual(status,200,text);result=json.loads(text)['data'];self.assertEqual(result['admin_session']['state'],'locked')
        payload=result['access_token'].split('.')[1];decoded=json.loads(base64.urlsafe_b64decode(payload+'='*(-len(payload)%4)))
        self.assertEqual(decoded['admin_sid'],'fixture-session-2')
        self.assertEqual(self.sql('SELECT last_activity_at,expires_at FROM admin_pin_sessions WHERE user_id=2')[0],before)
        self.assertEqual(self.sql('SELECT is_revoked FROM refresh_tokens WHERE token_hash=?',(digest,))[0][0],1)
        self.assertEqual(self.request('/api/admin_customers.php',user=2)[0],423)
        self.assertTrue(any(k.lower()=='set-cookie' and v.startswith('ehub_admin_refresh_token=') for k,v in headers))
        self.sql("UPDATE admin_pin_sessions SET expires_at=datetime('now','-1 second') WHERE user_id=2")
        self.assertEqual(self.tool_post('admin_pin.php',{'action':'unlock','pin':'654321'})[0],401)

    def test_pin_logout_revokes_bound_staff_session(self):
        self.pin_fixture();cookie='offline-session-logout';digest=hashlib.sha256(cookie.encode()).hexdigest()
        self.sql('INSERT INTO refresh_tokens (user_id,token_hash) VALUES (2,?)',(digest,))
        self.sql('UPDATE admin_pin_sessions SET refresh_hash=? WHERE user_id=2',(digest,))
        self.assertEqual(self.request('/api/logout.php','POST',user=None,headers={'Cookie':'ehub_admin_refresh_token='+cookie,'X-App-ID':'admin'})[0],200)
        self.assertEqual(self.request('/api/admin_customers.php',user=2)[0],401)

    def test_pin_seven_hour_absolute_deadline_requires_password_login(self):
        self.pin_fixture();self.sql("UPDATE admin_pin_sessions SET expires_at=datetime('now','-1 second') WHERE user_id=2")
        for path,method,body in [('/api/admin_pin.php','GET',None),('/api/admin_pin.php','POST',{'action':'unlock','pin':'654321'}),('/api/admin_customers.php','GET',None)]:
            self.assertEqual(self.request(path,method,body,user=2)[0],401)

    def test_pin_legacy_staff_tokens_and_customer_access_are_rejected(self):
        self.pin_fixture();self.sql('DELETE FROM admin_pin_sessions WHERE user_id=2')
        self.assertEqual(self.request('/api/admin_customers.php',user=2)[0],401)
        self.assertEqual(self.request('/api/admin_pin.php',user=1)[0],403)
        self.assertEqual(self.request('/api/test_security.php',user=1)[0],200)

    def test_pin_lock_also_blocks_report_download_tokens(self):
        self.pin_fixture()
        status,result=self.tool_post('generate_report_token.php',{})
        self.assertEqual(status,200,result)
        self.tool_post('admin_pin.php',{'action':'lock'})
        self.assertEqual(self.request('/api/admin_staff_report.php?dl_token='+result['dl_token'],user=None)[0],423)
        self.assertEqual(self.request('/api/admin_staff_report.php?token='+token(2,'super'),user=None)[0],401)

    def test_pin_audit_failure_keeps_workspace_locked(self):
        self.pin_fixture();self.tool_post('admin_pin.php',{'action':'lock'});self.sql('DROP TABLE admin_pin_audit')
        self.assertEqual(self.tool_post('admin_pin.php',{'action':'unlock','pin':'654321'})[0],500)
        self.assertEqual(self.request('/api/admin_customers.php',user=2)[0],423)

    def account_change(self, **changes):
        payload={'action':'set_status','id':1,'expected_version':0,'status':'Suspended','reason':'Reviewed account access request','confirm_email':''}
        payload.update(changes)
        return payload

    def test_account_directory_enforces_scope_and_paid_metrics(self):
        self.sql("INSERT INTO orders (user_id,total_amount,status) VALUES (1,100,'pending'),(1,40,'cancelled'),(1,25,'processing'),(1,30,'delivered')")
        for actor in [2,3,5]:
            status,text,_=self.request('/api/admin_customers.php',user=actor)
            self.assertEqual(status,200,text)
            rows=json.loads(text)['data'];self.assertEqual([r['id'] for r in rows],[1])
            self.assertEqual(float(rows[0]['paid_order_value']),55)
        for actor in [1,4,6]:
            self.assertEqual(self.request('/api/admin_customers.php',user=actor)[0],403)
        self.assertEqual(self.request('/api/admin_customers.php?scope=all',user=3)[0],403)
        self.assertEqual(self.request('/api/admin_customers.php?id=2',user=3)[0],404)
        self.assertEqual(len(json.loads(self.request('/api/admin_customers.php?scope=all',user=2)[1])['data']),6)

    def test_manager_cannot_promote_or_suspend_staff(self):
        for body in [self.account_change(action='set_role',role='store_manager'),self.account_change(id=2),self.account_change(id=4),self.account_change(id=3)]:
            status,result=self.tool_post('admin_customers.php',body,user=3)
            self.assertEqual(status,403,result)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM users WHERE status='Suspended'")[0][0],0)

    def test_account_changes_are_reviewed_versioned_and_revoke_sessions(self):
        self.sql("INSERT INTO refresh_tokens (user_id,token_hash) VALUES (1,'fixture-session')")
        status,result=self.tool_post('admin_customers.php',self.account_change(),user=3)
        self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT status,admin_version FROM users WHERE id=1')[0],('Suspended',1))
        self.assertEqual(self.sql('SELECT is_revoked FROM refresh_tokens')[0][0],1)
        self.assertEqual(self.sql('SELECT actor_id,target_id,new_value FROM account_access_audit')[0],(3,1,'Suspended'))
        self.assertEqual(self.tool_post('admin_customers.php',self.account_change(status='Active'),user=3)[0],409)
        self.assertEqual(self.tool_post('admin_customers.php',self.account_change(status='Active',expected_version=1),user=3)[0],200)

    def test_account_change_audit_failure_rolls_back(self):
        self.sql('DROP TABLE account_access_audit')
        status,result=self.tool_post('admin_customers.php',self.account_change())
        self.assertEqual(status,500,result)
        self.assertEqual(self.sql('SELECT status,admin_version FROM users WHERE id=1')[0],('Active',0))

    def test_account_changes_reject_unreviewed_and_retired_actions(self):
        self.sql("UPDATE users SET email='customer@example.invalid' WHERE id=1")
        for body in [self.account_change(),self.account_change(reason=''),self.account_change(expected_version=None),self.account_change(status='Purged'),self.account_change(action='toggle_status'),self.account_change(action='delete'),self.account_change(action='set_role',role='administrator')]:
            status,result=self.tool_post('admin_customers.php',body)
            self.assertEqual(status,400,result)
        self.assertEqual(self.sql('SELECT admin_version FROM users WHERE id=1')[0][0],0)

    def test_super_role_changes_keep_self_and_closed_accounts_protected(self):
        self.assertEqual(self.tool_post('admin_customers.php',self.account_change(id=2))[0],403)
        self.assertEqual(self.tool_post('admin_customers.php',self.account_change(action='set_role',role='marketing'))[0],200)
        self.assertEqual(self.sql('SELECT role,admin_version FROM users WHERE id=1')[0],('marketing',1))
        self.sql("UPDATE users SET status='Purged' WHERE id=1")
        self.assertEqual(self.tool_post('admin_customers.php',self.account_change(expected_version=1,status='Active'))[0],409)

    def test_closed_accounts_cannot_use_access_or_refresh_tokens(self):
        for state in ['Suspended','Deleted','Purged']:
            self.sql('UPDATE users SET status=? WHERE id=1',(state,))
            self.assertEqual(self.request('/api/orders.php',user=1)[0],403)

    def test_marketing_cannot_read_private_batch_customer_data(self):
        for actor in [4,6]:
            self.assertEqual(self.request('/api/batch.php','POST',{'resources':['users']},user=actor)[0],403)

    def test_public_cms_all_flag_does_not_expose_drafts(self):
        self.sql('CREATE TABLE cms_pages (id INTEGER PRIMARY KEY,slug VARCHAR(50),title VARCHAR(50),is_published INTEGER,updated_at TIMESTAMP)')
        self.sql("INSERT INTO cms_pages (id,slug,title,is_published) VALUES (1,'draft','Secret draft',0),(2,'public','Published',1)")
        status,text,_=self.request('/api/cms.php?all=1',user=None)
        self.assertEqual(status,200,text)
        self.assertEqual([p['slug'] for p in json.loads(text)['data']],['public'])

    def test_manager_can_read_customers(self):
        status, body, _ = self.request('/api/batch.php', 'POST', {'resources': ['users']}, user=3, role='store_manager')
        self.assertEqual(status, 200, body)
        self.assertEqual(len(json.loads(body)['data']['users']), 1)

    def test_security_reset_scripts_reject_http_without_mutation(self):
        for name, table in [('clear_rate_limits', 'api_rate_limits'), ('clear_access_restrictions', 'access_restrictions')]:
            with self.subTest(name=name):
                self.assertEqual(self.request('/api/' + name + '.php', user=None)[0], 403)
                self.assertEqual(self.sql('SELECT COUNT(*) FROM ' + table)[0][0], 1)

    def test_logout_revokes_refresh_cookie(self):
        self.sql('INSERT INTO refresh_tokens (user_id, token_hash) VALUES (1, ?)', (hashlib.sha256(b'offline-refresh').hexdigest(),))
        status, body, headers = self.request('/api/logout.php', 'POST', headers={'Cookie': 'ehub_store_refresh_token=offline-refresh'})
        self.assertEqual(status, 200, body)
        self.assertTrue(json.loads(body)['success'])
        self.assertEqual(self.sql('SELECT is_revoked FROM refresh_tokens')[0][0], 1)
        self.assertTrue(any(k.lower() == 'set-cookie' and 'ehub_store_refresh_token=' in v for k, v in headers))

    def test_checkout_rejects_inactive_product_despite_forged_browser_fields(self):
        for product_status in ['inactive', 'out_of_stock', 'archived']:
            with self.subTest(product_status=product_status):
                self.sql('UPDATE products SET status=? WHERE id=1', (product_status,))
                status, text, _ = self.request('/api/orders.php', 'POST', {
                    'items': [{'id': 1, 'quantity': 1, 'price': 1, 'status': 'active'}],
                    'delivery_method': 'pickup', 'pickup_location_id': 1, 'total_amount': 1})
                self.assertEqual(status, 400, text)
                self.assertEqual(self.sql('SELECT COUNT(*) FROM orders')[0][0], 0)
                self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0], 10)

    def test_policy_migration_archives_and_consolidates_visibility_once(self):
        if ARGS.mysql_client:self.skipTest('Policy migration fixture uses a disposable SQLite file; deployment migration is separately verified.')
        self.sql('CREATE TABLE site_settings (setting_key VARCHAR(100),setting_value TEXT,value_type VARCHAR(20),category VARCHAR(20),is_public INTEGER)')
        self.sql("INSERT INTO site_settings (setting_key,setting_value) VALUES ('flashSaleBannerEnabled','true'),('primaryColor','#ff0000')")
        self.sql('CREATE TABLE flash_sale_banner_settings (id INTEGER PRIMARY KEY,is_enabled INTEGER,include_promotion_items INTEGER,low_stock_enabled INTEGER,new_arrivals_days INTEGER,promotion_enabled INTEGER)')
        self.sql('INSERT INTO flash_sale_banner_settings VALUES (1,1,0,1,30,1)')
        directory=self.site/'tools'
        directory.mkdir(exist_ok=True)
        script=directory/'migrate_settings_policy.php'
        shutil.copy2(ROOT/'tools/migrate_settings_policy.php',script)
        env=os.environ.copy()
        env['ELECTROCOM_TEST_DB']=str(self.dbfile)
        env['SITE_EMAIL']='before@example.invalid'
        if ARGS.mysql_client:
            env['ELECTROCOM_TEST_MYSQL_DSN']=f'mysql:host=127.0.0.1;port={ARGS.mysql_port};dbname={self.database};charset=utf8mb4'
        else:
            env.pop('ELECTROCOM_TEST_MYSQL_DSN',None)
        for run in range(2):
            result=subprocess.run(self.php+['-d','extension=pdo_sqlite',str(script),'--apply'],env=env,capture_output=True,text=True)
            self.assertEqual(result.returncode,0,result.stdout+result.stderr)
            self.assertEqual(self.sql('SELECT is_enabled,include_promotion_items,low_stock_enabled,new_arrivals_days FROM flash_sale_banner_settings'),[(0,1,0,7)])
            self.assertEqual(self.sql('SELECT COUNT(*) FROM settings_policy_archive'),[(1,)])
        snapshot=json.loads(self.sql('SELECT snapshot_json FROM settings_policy_archive')[0][0])
        self.assertEqual(snapshot['promotion_settings']['include_promotion_items'],0)
        self.assertEqual(self.sql("SELECT setting_value FROM site_settings WHERE setting_key='primaryColor'")[0][0],'#ff0000')

    def test_overview_analytics_supports_missing_and_present_order_channels(self):
        self.sql('CREATE TABLE order_returns (id INTEGER PRIMARY KEY)')
        self.sql('CREATE TABLE refunds (id INTEGER PRIMARY KEY,order_id INTEGER,amount NUMERIC,method TEXT,status TEXT,created_at TEXT,note TEXT,approved_by INTEGER)')
        self.sql("INSERT INTO orders (id,user_id,total_amount,status) VALUES (101,1,100,'processing'),(102,1,99,'pending')")
        self.sql('INSERT INTO order_items (order_id,product_id,quantity,price_at_purchase) VALUES (101,1,1,100),(102,1,1,99)')
        cache=self.site/'api/data/analytics_cache_policy_v2.json'
        cache.unlink(missing_ok=True)
        for channel in ['online','pos']:
            if channel=='pos':
                self.sql('ALTER TABLE orders ADD COLUMN order_type VARCHAR(20) NULL')
                self.sql("UPDATE orders SET order_type='pos' WHERE id=101")
                cache.unlink(missing_ok=True)
            status,body,_=self.request('/api/admin_analytics.php',user=2,role='super')
            self.assertEqual(status,200,body)
            data=json.loads(body)['data']
            self.assertEqual(float(data['total_revenue']),100)
            self.assertEqual(float(data['revenue_'+channel]),100)
            self.assertEqual(data['pending_orders'],1)
            self.assertEqual(float(data['avg_order_value']),100)
            self.assertEqual(int(data['top_products'][0]['total_sold']),1)
            self.assertEqual(float(data['sales_by_category'][0]['revenue']),100)
        self.assertEqual(self.request('/api/admin_analytics.php',user=1,role='customer')[0],403)

    def test_versioned_brand_asset_serves_only_the_pinned_image(self):
        conn=http.client.HTTPConnection('127.0.0.1',self.port,timeout=10)
        conn.request('GET','/api/brand_asset.php?path=../app/.env')
        response=conn.getresponse()
        self.assertEqual(response.status,200)
        self.assertEqual(response.getheader('Content-Type'),'image/png')
        self.assertTrue(response.read().startswith(bytes([137,80,78,71])))
        conn.close()

    def test_checkout_ignores_forged_browser_price_and_total(self):
        order = self.checkout(items=[{'id': 1, 'quantity': 2, 'price': 0.01}], total_amount=0.02)
        self.assertEqual(self.sql('SELECT total_amount FROM orders WHERE id=?', (order['order_id'],))[0][0], 200)

    def test_pending_cancellation_does_not_inflate_stock(self):
        order = self.checkout()
        self.assertEqual(self.request('/api/orders.php?order_id=' + str(order['order_id']), 'DELETE')[0], 200)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0], 10)

    def test_paid_checkout_deducts_stock(self):
        order = self.checkout(payment_reference='offline-paid')
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0], 9)
        self.assertEqual(self.sql('SELECT status FROM orders WHERE id=?', (order['order_id'],))[0][0], 'processing')

    def test_invalid_quantities_are_rejected(self):
        for qty in [-1, 0, 1.5, True, '1.5']:
            with self.subTest(quantity=qty):
                status, body, _ = self.request('/api/orders.php', 'POST', {'items': [{'id': 1, 'quantity': 2}, {'id': 2, 'quantity': qty}], 'delivery_method': 'pickup', 'pickup_location_id': 1})
                self.assertEqual(status, 400, body)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM orders')[0][0], 0)

    def test_duplicate_lines_cannot_overreserve(self):
        status, body, _ = self.request('/api/orders.php', 'POST', {'items': [{'id': 1, 'quantity': 6}, {'id': 1, 'quantity': 6}], 'delivery_method': 'pickup', 'pickup_location_id': 1})
        self.assertEqual(status, 400, body)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM orders')[0][0], 0)

    def test_pickup_fee_is_included_in_server_total(self):
        self.sql('UPDATE pickup_locations SET fee=5')
        order = self.checkout()
        self.assertEqual(self.sql('SELECT total_amount FROM orders WHERE id=?', (order['order_id'],))[0][0], 105)

    def test_valid_existing_payment_reference_can_complete_own_pending_order(self):
        order = self.checkout()
        status, body, _ = self.request('/api/verify_payment.php', 'POST', {'reference': order['payment_reference'], 'order_id': order['order_id']})
        self.assertEqual(status, 200, body)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0], 9)

    def test_revoked_staff_token_is_rejected(self):
        staff_token = token(2, 'super')
        self.sql("INSERT INTO revoked_tokens (token_signature, expires_at) VALUES (?, datetime('now', '+1 hour'))", (staff_token.split('.')[2],))
        status, body, _ = self.request('/api/cleanup_analytics_history.php', 'POST', {}, user=2, role='super')
        self.assertEqual(status, 401, body)

    def test_paid_cancellation_cannot_bypass_staff_refund_workflow(self):
        order = self.checkout(payment_reference='offline-paid')
        url = '/api/orders.php?order_id=' + str(order['order_id'])
        self.assertEqual(self.request(url, 'DELETE')[0], 409)
        self.assertEqual(self.request(url, 'DELETE')[0], 409)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0], 9)
        self.assertEqual(self.sql('SELECT status FROM orders WHERE id=?',(order['order_id'],))[0][0],'processing')

    def test_repeated_verification_does_not_deduct_twice(self):
        order = self.checkout()
        body = {'reference': order['payment_reference'], 'order_id': order['order_id']}
        for _ in range(2):
            self.assertEqual(self.request('/api/verify_payment.php', 'POST', body)[0], 200)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0], 9)

    def test_verification_failure_rolls_back_completion(self):
        order = self.checkout()
        self.sql('UPDATE products SET stock_quantity=0 WHERE id=1')
        status, body, _ = self.request('/api/verify_payment.php', 'POST', {'reference': order['payment_reference'], 'order_id': order['order_id']})
        self.assertEqual(status, 500, body)
        self.assertEqual(self.sql('SELECT status FROM orders')[0][0], 'pending')
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notifications')[0][0], 0)

    def test_failure_on_second_product_rolls_back_first_stock_deduction(self):
        order = self.checkout(items=[{'id': 1, 'quantity': 1}, {'id': 2, 'quantity': 1}])
        self.sql('UPDATE test_gateway SET amount=19000')
        self.sql('UPDATE products SET stock_quantity=0 WHERE id=2')
        self.assertEqual(self.request('/api/verify_payment.php', 'POST', {'reference': order['payment_reference'], 'order_id': order['order_id']})[0], 500)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0], 10)
        self.assertEqual(self.sql('SELECT status FROM orders')[0][0], 'pending')

    def test_other_customers_order_cannot_be_paid(self):
        order = self.checkout()
        self.sql('UPDATE orders SET user_id=3')
        status, body, _ = self.request('/api/verify_payment.php', 'POST', {'reference': order['payment_reference'], 'order_id': order['order_id']})
        self.assertEqual(status, 403, body)
        self.assertEqual(self.sql('SELECT status FROM orders')[0][0], 'pending')

    def test_cancelled_order_cannot_be_completed(self):
        order = self.checkout()
        self.request('/api/orders.php?order_id=' + str(order['order_id']), 'DELETE')
        self.assertEqual(self.request('/api/verify_payment.php', 'POST', {'reference': order['payment_reference'], 'order_id': order['order_id']})[0], 409)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0], 10)

    def test_wrong_currency_cannot_complete_an_order(self):
        order = self.checkout()
        self.sql("UPDATE test_gateway SET currency='USD'")
        self.assertEqual(self.request('/api/verify_payment.php', 'POST', {'reference': order['payment_reference'], 'order_id': order['order_id']})[0], 400)
        self.assertEqual(self.sql('SELECT status FROM orders')[0][0], 'pending')

    def test_door_delivery_fee_is_calculated_server_side(self):
        order = self.checkout(delivery_method='door_to_door', shipping_region='Greater Accra', total_amount=1)
        self.assertEqual(self.sql('SELECT total_amount FROM orders')[0][0], 115)

    def test_cron_jobs_reject_http_before_doing_work(self):
        for file in (ROOT / 'api').glob('cron_*.php'):
            with self.subTest(script=file.name):
                self.assertEqual(self.request('/api/' + file.name, user=None)[0], 403)

    def test_notifications_are_queued_with_paid_order(self):
        self.sql("UPDATE users SET email='offline@example.invalid', email_notif=1 WHERE id=1")
        key = 'INTEGER AUTO_INCREMENT PRIMARY KEY' if ARGS.mysql_client else 'INTEGER PRIMARY KEY'
        self.sql(f'CREATE TABLE IF NOT EXISTS notification_queue (id {key}, type TEXT, recipient TEXT, subject TEXT, message TEXT, payload TEXT)')
        self.checkout(payment_reference='offline-paid')
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notification_queue')[0][0], 1)

    def test_guest_cannot_read_private_batch(self):
        self.assertEqual(self.request('/api/batch.php', 'POST', {'resources': ['users']}, user=None)[0], 401)

    def test_manager_cannot_list_backups(self):
        self.assertEqual(self.request('/api/batch.php', 'POST', {'resources': ['backups']}, user=3, role='store_manager')[0], 403)

    def test_repeated_checkout_with_same_key_returns_same_order(self):
        first = self.checkout(idempotency_key='offline-key')
        second = self.checkout(idempotency_key='offline-key')
        self.assertEqual(first['order_id'], second['order_id'])
        self.assertEqual(self.sql('SELECT COUNT(*) FROM orders')[0][0], 1)

    def test_failed_payment_does_not_poison_idempotency_key(self):
        self.sql('UPDATE test_gateway SET amount=100')
        status, _, _ = self.request('/api/orders.php', 'POST', {'items': [{'id': 1, 'quantity': 1}], 'pickup_location_id': 1, 'idempotency_key': 'retry-key', 'payment_reference': 'retry-paid'})
        self.assertEqual(status, 400)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_idempotency')[0][0], 0)
        self.sql('UPDATE test_gateway SET amount=10000')
        self.checkout(idempotency_key='retry-key', payment_reference='retry-paid')

    def test_payment_retry_after_picker_update_does_not_deduct_again(self):
        order = self.checkout(payment_reference='offline-paid')
        self.sql("UPDATE orders SET status='picked'")
        status, body, _ = self.request('/api/verify_payment.php', 'POST', {'reference': order['payment_reference'], 'order_id': order['order_id']})
        self.assertEqual(status, 200, body)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0], 9)

    def test_unrelated_payment_reference_is_rejected(self):
        order = self.checkout()
        self.assertEqual(self.request('/api/verify_payment.php', 'POST', {'reference': 'unrelated', 'order_id': order['order_id']})[0], 409)
        self.assertEqual(self.sql('SELECT status FROM orders')[0][0], 'pending')

    def test_unsigned_super_token_does_not_bypass_security(self):
        forged = token(2, 'super').rsplit('.', 1)[0] + '.forged'
        status, body, _ = self.request('/api/test_security.php', headers={'Authorization': 'Bearer ' + forged})
        self.assertEqual(status, 200, body)
        self.assertFalse(json.loads(body)['super'])

    def test_signed_super_token_passes_super_check(self):
        status, body, _ = self.request('/api/test_security.php', user=2, role='super')
        self.assertEqual(status, 200, body)
        self.assertTrue(json.loads(body)['super'])

    def test_shipping_estimate_and_checkout_agree_on_region_codes(self):
        for region, expected in [('GA', 15), ('Greater Accra', 15), ('Greater Accra (GA)', 15), ('AK', 35)]:
            with self.subTest(region=region):
                status, body, _ = self.request('/api/fetch_shipping.php', 'POST', {'region': region, 'subtotal': 100})
                self.assertEqual(status, 200, body)
                self.assertEqual(json.loads(body)['fee'], expected)
                order = self.checkout(delivery_method='door_to_door', shipping_region=region)
                self.assertEqual(self.sql('SELECT total_amount FROM orders WHERE id=?', (order['order_id'],))[0][0], 100 + expected)

    def test_item_shipping_formula_and_snapshot_match_pickup_and_delivery(self):
        self.sql('UPDATE products SET shipping_fee_cents=250 WHERE id=1')
        self.sql('UPDATE pickup_locations SET fee=12.50 WHERE id=1')
        items=[{'id':1,'quantity':2,'shipping_fee_cents':0},{'id':2,'quantity':1,'shipping_fee_cents':999999}]
        for method,base in [('pickup',12.5),('door_to_door',15)]:
            status,text,_=self.request('/api/fetch_shipping.php','POST',{'items':items,'region':'GA','subtotal':99999,'delivery_method':method,'pickup_location_id':1})
            quote=json.loads(text);self.assertEqual(status,200,quote);self.assertEqual(quote['base_fee'],base);self.assertEqual(quote['item_fee'],5);self.assertEqual(quote['fee'],base+5);self.assertFalse(quote['is_discounted'])
            order=self.checkout(items=items,delivery_method=method,shipping_region='GA',shipping_fee=0,total_amount=1)
            self.assertEqual(float(self.sql('SELECT total_amount FROM orders WHERE id=?',(order['order_id'],))[0][0]),290+base+5)
            self.assertEqual(self.sql('SELECT base_shipping_cents,item_shipping_cents,shipping_cents FROM order_pricing_breakdowns WHERE order_id=?',(order['order_id'],))[0],(int(base*100),500,int((base+5)*100)))
        self.sql('UPDATE products SET shipping_fee_cents=900 WHERE id=1')
        self.assertEqual(self.sql('SELECT item_shipping_cents FROM order_pricing_breakdowns ORDER BY order_id'),[(500,),(500,)])

    def test_item_shipping_invalid_input_and_base_promotion(self):
        self.sql('UPDATE products SET price=1500,shipping_fee_cents=325 WHERE id=1')
        status,text,_=self.request('/api/fetch_shipping.php','POST',{'items':[{'id':1,'quantity':1}],'region':'GA','subtotal':0})
        data=json.loads(text);self.assertEqual(status,200,data);self.assertEqual((data['base_fee'],data['item_fee'],data['fee']),(7.5,3.25,10.75))
        for items in [[{'id':1,'quantity':0}],[{'id':9999,'quantity':1}],[{'id':1,'quantity':0.5}],[{'id':1,'quantity':999999999999}]]:
            status,text,_=self.request('/api/fetch_shipping.php','POST',{'items':items,'region':'GA'});self.assertEqual(status,400,text)
        self.sql("UPDATE products SET status='inactive' WHERE id=1")
        self.assertEqual(self.request('/api/fetch_shipping.php','POST',{'items':[{'id':1,'quantity':1}],'region':'GA'})[0],400)

    def test_catalog_item_shipping_validation_and_legacy_edit_preserves_fee(self):
        self.admin_tool_fixture()
        for value in [-1,'1.234','NaN',True,None,'',{},'1e3']:
            self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(shipping_fee=value))[0],400,value)
        self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(shipping_fee='2.50'))[0],200)
        self.assertEqual(self.sql('SELECT shipping_fee_cents FROM products WHERE id=1'),[(250,)])
        self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(expected_version=1))[0],200)
        self.assertEqual(self.sql('SELECT shipping_fee_cents FROM products WHERE id=1'),[(250,)])
        self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(expected_version=2,shipping_fee='0'))[0],200)
        self.assertEqual(self.sql('SELECT shipping_fee_cents FROM products WHERE id=1'),[(0,)])

    def test_mysql_concurrent_payment_completion_deducts_once(self):
        if not ARGS.mysql_client: self.skipTest('Requires real MySQL row locks')
        order = self.checkout()
        command = self.php + [str(ROOT / 'tests/fixtures/complete_order.php'), str(self.site), str(order['order_id'])]
        first = subprocess.Popen(command + ['hold'], env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            self.assertEqual(first.stdout.readline().strip(), 'LOCKED')
            second = subprocess.run(command, env=self.env, capture_output=True, text=True, timeout=10, check=True)
            output, errors = first.communicate(timeout=10)
            self.assertEqual(first.returncode, 0, errors)
            self.assertTrue(json.loads(output)['completed'])
            self.assertFalse(json.loads(second.stdout)['completed'])
            self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0], 9)
        finally:
            if first.poll() is None:
                first.kill()
                first.wait()

    def test_mysql_real_bootstrap_logs_once_and_enforces_restrictions(self):
        if not ARGS.mysql_client: self.skipTest('Requires the production MySQL bootstrap')
        self.sql('DROP TABLE api_rate_limits')
        self.sql("CREATE TABLE api_rate_limits (rate_key VARCHAR(100), action VARCHAR(50), request_count INT DEFAULT 1, last_request TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY(rate_key,action))")
        self.sql('DROP TABLE access_restrictions')
        self.sql('CREATE TABLE access_restrictions (type VARCHAR(20), value VARCHAR(255), reason TEXT, UNIQUE(type,value))')
        self.sql('CREATE TABLE traffic_logs (ip_address VARCHAR(45), country VARCHAR(100), request_url TEXT, user_agent TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)')
        status, body, _ = self.request('/api/test_real_boot.php', user=None)
        self.assertEqual(status, 200, body)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM traffic_logs')[0][0], 1)
        self.assertEqual(self.sql("SELECT requests FROM security_request_limits")[0][0], 1)
        self.sql("INSERT INTO access_restrictions VALUES ('ip','127.0.0.1','offline-test')")
        self.assertEqual(self.request('/api/test_real_boot.php', user=None)[0], 403)

    def test_process_environment_works_when_php_env_array_is_disabled(self):
        env = os.environ.copy()
        env.update(APP_ENV='production', DB_HOST='127.0.0.1', DB_PASS='offline-test',
                   JWT_SECRET=SECRET.decode(), PAYSTACK_SECRET='offline-payment', APP_URL='http://127.0.0.1:9999')
        script = "$config = require $argv[1]; echo json_encode(['jwt'=>strlen($config['JWT_SECRET']) >= 32,'payment'=>$config['PAYSTACK_SECRET']==='offline-payment','url'=>$config['APP_URL']]);"
        result = subprocess.run(self.php + ['-d', 'variables_order=GPCS', '-r', script, str(ROOT / 'app/config.php')], env=env, capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(result.stdout), {'jwt': True, 'payment': True, 'url': 'http://127.0.0.1:9999'})



    def staff_workflow_fixture(self):
        if ARGS.mysql_client:self.skipTest('SQLite workflow contract; native schema checked separately.')
        self.sql('CREATE TABLE admin_messages(id INTEGER PRIMARY KEY,sender_id INTEGER,receiver_id INTEGER,message TEXT,attachment_url TEXT,reply_to_id INTEGER,is_read INTEGER DEFAULT 0,is_pinned INTEGER DEFAULT 0,pinned_by INTEGER,deleted_at TEXT,admin_version INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP)')
        self.sql('CREATE TABLE staff_workflow_operations(operation_key TEXT PRIMARY KEY,actor_id INTEGER,request_hash TEXT,result_json TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)')
        self.sql('CREATE TABLE admin_audit_logs(id INTEGER PRIMARY KEY,actor_user_id INTEGER,actor_role TEXT,action TEXT,entity_type TEXT,entity_id TEXT,changes_json TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)')

    def chat_send(self,**changes):
        return {'receiver_id':'global','message':'Synthetic staff update','operation_key':uuid.uuid4().hex,**changes}

    def test_staff_chat_send_is_idempotent_and_scoped(self):
        self.staff_workflow_fixture();body=self.chat_send(receiver_id=3)
        status,result=self.tool_post('admin_chat.php?action=send',body);self.assertEqual(status,200,result)
        self.assertEqual(self.tool_post('admin_chat.php?action=send',body)[0],200)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM admin_messages')[0][0],1)
        self.assertEqual(self.tool_post('admin_chat.php?action=send',{**body,'message':'Changed retry'})[0],400)
        self.assertEqual(self.tool_post('admin_chat.php?action=send',self.chat_send(receiver_id=1))[0],400)
        self.assertEqual(self.tool_post('admin_chat.php?action=send',self.chat_send(send_email=True))[0],400)
        self.assertEqual(self.request('/api/admin_chat.php?action=history',user=1)[0],403)
        items=json.loads(self.request('/api/admin_chat.php?action=history&with_user=3',user=4,role='marketing')[1])['data']['items'];self.assertEqual(items,[])
        self.assertEqual(self.tool_post('admin_chat.php?action=send',self.chat_send(reply_to_id=result['data']['message_id']))[0],400)

    def test_staff_chat_review_versions_retention_and_reply(self):
        self.staff_workflow_fixture();_,result=self.tool_post('admin_chat.php?action=send',self.chat_send());mid=result['data']['message_id']
        self.assertEqual(self.tool_post('admin_chat.php?action=send',self.chat_send(reply_to_id=mid))[0],200)
        body={'message_id':mid,'operation_key':uuid.uuid4().hex,'expected_version':0,'reason':'Review this shared team update','reviewed':True,'is_pinned':True}
        self.assertEqual(self.tool_post('admin_chat.php?action=pin',body,user=4)[0],403)
        self.assertEqual(self.tool_post('admin_chat.php?action=pin',body)[0],200)
        self.assertEqual(self.tool_post('admin_chat.php?action=remove',{**body,'operation_key':uuid.uuid4().hex})[0],409)
        remove={**body,'expected_version':1,'operation_key':uuid.uuid4().hex}
        self.assertEqual(self.tool_post('admin_chat.php?action=remove',remove)[0],200)
        self.assertEqual(self.tool_post('admin_chat.php?action=remove',remove)[0],200)
        data=json.loads(self.request('/api/admin_chat.php?action=history',user=2,role='super')[1])['data']
        self.assertEqual(data['items'][0]['message'],'Message removed');self.assertEqual(data['items'][1]['reply']['message'],'Message removed')
        self.assertEqual(self.sql('SELECT COUNT(*) FROM admin_messages')[0][0],2)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM admin_audit_logs')[0][0],2)
        self.assertNotIn('Synthetic staff update',self.sql('SELECT changes_json FROM admin_audit_logs')[0][0])

    def test_staff_chat_cursor_private_attachment_and_audit_rollback(self):
        self.staff_workflow_fixture()
        for n in range(55):self.sql('INSERT INTO admin_messages(sender_id,message) VALUES(2,?)',(str(n),))
        data=json.loads(self.request('/api/admin_chat.php?action=history',user=2,role='super')[1])['data']
        self.assertEqual(len(data['items']),50);self.assertEqual(data['items'][0]['id'],6);self.assertEqual(data['next_cursor'],6)
        older=json.loads(self.request('/api/admin_chat.php?action=history&before_id=6',user=2,role='super')[1])['data'];self.assertEqual(len(older['items']),5)
        png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
        status,res=self.tool_post('admin_chat.php?action=send',self.chat_send(receiver_id=3,attachment_base64=png));self.assertEqual(status,200,res);mid=res['data']['message_id']
        self.assertEqual(self.request('/api/admin_chat.php?action=attachment&message_id='+str(mid),user=3,role='store_manager',headers={'Range':'bytes=0-0'})[0],200)
        self.assertEqual(self.request('/api/admin_chat.php?action=attachment&message_id='+str(mid),user=4,role='marketing')[0],404)
        path=self.sql('SELECT attachment_url FROM admin_messages WHERE id=?',(mid,))[0][0];self.assertTrue(path.startswith('private-chat/'))
        self.assertNotIn('attachment_url',json.loads(self.request('/api/admin_chat.php?action=history&with_user=3',user=2,role='super')[1])['data']['items'][0])
        self.sql("CREATE TRIGGER reject_chat_audit BEFORE INSERT ON admin_audit_logs BEGIN SELECT RAISE(ABORT,'test failure'); END")
        self.assertEqual(self.tool_post('admin_chat.php?action=remove',{'message_id':mid,'expected_version':0,'reviewed':True,'reason':'Remove this test attachment','operation_key':uuid.uuid4().hex})[0],500)
        self.assertIsNone(self.sql('SELECT deleted_at FROM admin_messages WHERE id=?',(mid,))[0][0])

    def scoped_request(self,path,method='GET',body=None,user=2,app='storefront',**headers):
        role={1:'customer',2:'super',3:'store_manager',4:'marketing',5:'accountant',6:'picker'}.get(user,'customer')
        return self.request(path,method,body,user=None,headers={'Authorization':'Bearer '+token(user,role,app),'X-App-ID':app,**headers})

    def notification_scope_fixture(self):
        self.sql("INSERT INTO notifications(id,user_id,title,message,type,audience,recipient_role) VALUES(101,2,'Own purchase','Customer order','order','customer',NULL),(102,2,'Operations need attention','Private operations','security','staff','super'),(103,2,'Staff campaign','Staff only','promo','staff','super'),(104,3,'Other user','Private manager','info','staff','store_manager'),(105,2,'Old picker work','Wrong role','info','staff','picker'),(106,2,'Unknown legacy','Ambiguous','info','unclassified',NULL),(107,1,'Customer promotion','Public offer','promo','customer',NULL)")

    def test_notification_interfaces_isolate_list_counts_batch_and_all_mutations(self):
        self.notification_scope_fixture()
        status,text,_=self.scoped_request('/api/get_notifications.php');data=json.loads(text);self.assertEqual(status,200,data);self.assertEqual([n['id'] for n in data['data']],[101]);self.assertEqual(data['meta']['unread_count'],1)
        status,text,_=self.scoped_request('/api/get_notifications.php',app='admin');data=json.loads(text);self.assertEqual(status,200,data);self.assertEqual([n['id'] for n in data['data']],[103,102]);self.assertEqual(data['meta']['unread_count'],2)
        for app,expected in [('storefront',[101]),('admin',[103,102])]:
            status,text,_=self.scoped_request('/api/batch.php','POST',{'resources':['notifications']},app=app);self.assertEqual(status,200,text);self.assertEqual([n['id'] for n in json.loads(text)['data']['notifications']],expected)
        for action in ['mark_read','dismiss','restore','delete']:
            self.assertEqual(self.scoped_request('/api/get_notifications.php?action='+action,'POST',{'id':102})[0],404)
            self.assertEqual(self.scoped_request('/api/get_notifications.php?action='+action,'POST',{'id':101},app='admin')[0],404)
            self.assertEqual(self.scoped_request('/api/get_notifications.php?action='+action,'POST',{'id':104},app='admin')[0],404)
            self.assertEqual(self.scoped_request('/api/get_notifications.php?action='+action,'POST',{'id':105},app='admin')[0],404)
        self.assertEqual(self.scoped_request('/api/get_notifications.php?action=mark_all_read','POST',{'through_id':999})[0],200)
        self.assertEqual(self.sql('SELECT id FROM notifications WHERE is_read=1'),[(101,)])
        self.assertEqual(self.scoped_request('/api/get_notifications.php?action=mark_all_read','POST',{'through_id':999},app='admin')[0],200)
        self.assertEqual(self.sql('SELECT id FROM notifications WHERE is_read=1 ORDER BY id'),[(101,),(102,),(103,)])
        self.assertEqual(self.scoped_request('/api/get_notifications.php?action=dismiss','POST',{'id':102},app='admin')[0],200)
        archived=json.loads(self.scoped_request('/api/get_notifications.php?scope=archived',app='admin')[1]);self.assertEqual([n['id'] for n in archived['data']],[102])
        self.assertEqual(json.loads(self.scoped_request('/api/get_notifications.php?scope=archived')[1])['data'],[])

    def test_storefront_staff_token_cannot_escalate_via_headers_roles_or_refresh(self):
        self.notification_scope_fixture()
        self.assertEqual(self.scoped_request('/api/get_notifications.php?admin=true')[0],403)
        self.assertEqual(self.scoped_request('/api/get_notifications.php',**{'X-App-ID':'admin'})[0],403)
        self.assertEqual(self.scoped_request('/api/admin_catalog.php',**{'X-App-ID':'admin'})[0],403)
        self.assertEqual(self.scoped_request('/api/batch.php','POST',{'resources':['users']},**{'X-App-ID':'admin'})[0],403)
        self.assertEqual(self.scoped_request('/api/get_notifications.php',user=1,app='admin')[0],403)
        self.sql("UPDATE admin_pin_sessions SET locked_at=CURRENT_TIMESTAMP WHERE user_id=2")
        self.assertEqual(self.scoped_request('/api/get_notifications.php')[0],200)
        self.assertEqual(self.scoped_request('/api/get_notifications.php',app='admin')[0],423)
        self.sql("INSERT INTO notifications(user_id,title,message,type,audience,recipient_role) VALUES(6,'Assignment','Picker only','info','staff','picker')")
        self.assertEqual(len(json.loads(self.scoped_request('/api/get_notifications.php',user=6,app='admin')[1])['data']),1)
        self.sql("UPDATE users SET role='marketing' WHERE id=6")
        self.assertEqual(json.loads(self.scoped_request('/api/get_notifications.php',user=6,app='admin')[1])['data'],[])

    def test_staff_refresh_credentials_remain_bound_to_their_interface(self):
        for column in ['ip_address VARCHAR(45)','user_agent TEXT','expires_at DATETIME','last_used_at DATETIME']:
            self.sql('ALTER TABLE refresh_tokens ADD COLUMN '+column)
        cookie='staff-storefront-only';digest=hashlib.sha256(cookie.encode()).hexdigest()
        self.sql("UPDATE storefront_sessions SET refresh_hash=? WHERE user_id=2",(digest,))
        self.sql("INSERT INTO refresh_tokens(user_id,token_hash,expires_at,last_used_at) VALUES(2,?,datetime('now','+1 day'),datetime('now'))",(digest,))
        self.assertEqual(self.request('/api/refresh.php','POST',user=None,headers={'Cookie':'ehub_admin_refresh_token='+cookie,'X-App-ID':'admin'})[0],401)
        self.sql("UPDATE admin_pin_sessions SET locked_at=CURRENT_TIMESTAMP WHERE user_id=2")
        status,text,headers=self.request('/api/refresh.php','POST',user=None,headers={'Cookie':'ehub_store_refresh_token='+cookie,'X-App-ID':'storefront'});self.assertEqual(status,200,text)
        access=json.loads(text)['data']['access_token'];payload=json.loads(base64.urlsafe_b64decode(access.split('.')[1]+'='*(-len(access.split('.')[1])%4)))
        self.assertEqual(payload['session_app'],'storefront');self.assertIsNone(payload['admin_sid'])
        self.assertEqual(self.request('/api/get_notifications.php',user=None,headers={'Authorization':'Bearer '+access,'X-App-ID':'storefront'})[0],200)
        self.assertEqual(self.request('/api/admin_catalog.php',user=None,headers={'Authorization':'Bearer '+access,'X-App-ID':'admin'})[0],403)
        bound='staff-admin-only';digest=hashlib.sha256(bound.encode()).hexdigest();self.sql("INSERT INTO refresh_tokens(user_id,token_hash,expires_at,last_used_at) VALUES(2,?,datetime('now','+1 day'),datetime('now'))",(digest,))
        self.sql('UPDATE admin_pin_sessions SET refresh_hash=? WHERE user_id=2',(digest,))
        self.assertEqual(self.request('/api/refresh.php','POST',user=None,headers={'Cookie':'ehub_store_refresh_token='+bound,'X-App-ID':'storefront'})[0],401)
        status,text,_=self.request('/api/refresh.php','POST',user=None,headers={'Cookie':'ehub_admin_refresh_token='+bound,'X-App-ID':'admin'});self.assertEqual(status,200,text)
        payload=json.loads(text)['data']['access_token'].split('.')[1];payload=json.loads(base64.urlsafe_b64decode(payload+'='*(-len(payload)%4)));self.assertEqual(payload['session_app'],'admin');self.assertEqual(payload['admin_sid'],'fixture-session-2')

    def test_notification_legacy_classification_is_idempotent_and_preserves_unread_and_unknown(self):
        self.sql("INSERT INTO notifications(id,user_id,title,message,type,is_read) VALUES(1,2,'Operations need attention','Private operations','security',0),(2,2,'New Order Received','Other buyer order','order',1),(3,2,'Order Placed Successfully','Own buyer order','order',0),(4,2,'Unclassified staff info','Unknown','info',0),(5,2,'Old staff campaign','Ambiguous audience','promo',0),(6,1,'Offer','Customer promo','promo',0),(7,2,'Picking assignment','Old role','info',0)")
        program="require $argv[1].'/app/notification_migration.php';require $argv[1].'/app/db.php';echo json_encode(classifyLegacyNotifications($pdo));"
        def run():return subprocess.run([*self.php,'-d','extension=pdo_sqlite','-r',program,str(self.site)],capture_output=True,text=True,check=True).stdout
        first=run();self.assertEqual(run(),first)
        self.assertEqual(self.sql('SELECT id,audience,recipient_role,is_read FROM notifications ORDER BY id'),[(1,'staff','super',0),(2,'staff','super',1),(3,'customer',None,0),(4,'unclassified',None,0),(5,'unclassified',None,0),(6,'customer',None,0),(7,'staff','picker',0)])
        self.assertEqual([n['id'] for n in json.loads(self.scoped_request('/api/get_notifications.php')[1])['data']],[3])
        self.assertEqual([n['id'] for n in json.loads(self.scoped_request('/api/get_notifications.php',app='admin')[1])['data']],[2,1])

    def test_inbox_ownership_snapshot_and_dismissal(self):
        self.sql("INSERT INTO notifications(id,user_id,title,message,type,audience,recipient_role) VALUES(1,2,'First','Own alert','info','staff','super'),(2,3,'Private','Other staff alert','system','staff','store_manager'),(3,2,'Later','After snapshot','promo','staff','super')")
        status,text,_=self.request('/api/get_notifications.php?admin=true',user=2,role='super',headers={'X-App-ID':'admin'});result=json.loads(text);self.assertEqual(status,200,result);self.assertEqual(result['meta']['unread_count'],2);self.assertEqual([n['id'] for n in result['data']],[3,1])
        self.assertEqual(self.tool_post('get_notifications.php?action=delete',{'id':2})[0],404)
        self.assertEqual(self.tool_post('get_notifications.php?action=mark_all_read',{'through_id':1})[0],200)
        self.assertEqual(self.sql('SELECT is_read FROM notifications WHERE id=3')[0][0],0)
        self.assertEqual(self.tool_post('get_notifications.php?action=dismiss',{'id':1})[0],200)
        archived=json.loads(self.request('/api/get_notifications.php?scope=archived',user=2,role='super',headers={'X-App-ID':'admin'})[1]);self.assertEqual([n['id'] for n in archived['data']],[1])
        self.assertEqual(self.tool_post('get_notifications.php?action=restore',{'id':1})[0],200);self.assertEqual(self.sql('SELECT COUNT(*) FROM notifications')[0][0],3)
        self.assertEqual(self.tool_post('get_notifications.php?action=mark_all_read',{})[0],400)

    def test_saved_carts_use_current_catalog_not_browser_prices(self):
        self.sql('ALTER TABLE products ADD COLUMN image_url TEXT')
        self.sql('UPDATE products SET discount_percent=20 WHERE id=1')
        cart=json.dumps([{'id':1,'quantity':2,'price':1,'name':'Forged name'},{'id':999,'quantity':1}])
        self.sql("INSERT INTO abandoned_carts(id,user_id,status,cart_data,last_updated) VALUES(1,1,'active',?,'2020-01-01 00:00:00')",(cart,))
        status,text,_=self.request('/api/admin_abandoned_carts.php',user=2,role='super');res=json.loads(text);self.assertEqual(status,200,res)
        row=res['data']['items'][0];self.assertEqual(row['estimated_value'],160);self.assertEqual(row['items'][0]['name'],'A');self.assertEqual(row['unavailable_lines'],1)
        self.assertEqual(json.loads(self.request('/api/admin_abandoned_carts.php?state=active',user=2,role='super')[1])['data']['total'],0)
        self.assertEqual(self.request('/api/admin_abandoned_carts.php',user=6,role='picker')[0],403)
        self.assertEqual(self.tool_post('admin_abandoned_carts.php',{'action':'send_recovery'})[0],405)
        self.assertEqual(self.request('/api/cart_sync.php','POST',{'cart':[{'id':1,'quantity':-1}]})[0],400)

    def test_reporting_confirmed_orders_refund_timing_and_dates(self):
        self.finance_fixture()
        self.sql("UPDATE orders SET created_at='2026-11-01 12:00:00',total_amount=150 WHERE id=10")
        self.sql("INSERT INTO orders(id,user_id,total_amount,status,created_at) VALUES(11,1,999,'pending','2026-11-01 12:00:00')")
        self.sql("INSERT INTO refunds(id,order_id,amount,status,created_at,processed_at) VALUES(1,10,20,'processed','2026-10-01 12:00:00','2026-11-01 12:00:00'),(2,10,80,'pending','2026-11-01 12:00:00',NULL),(3,10,80,'failed','2026-11-01 12:00:00',NULL)")
        url='/api/admin_financial_reports.php?start=2026-11-01&end=2026-11-02'
        status,text,_=self.request(url,user=5,role='accountant');res=json.loads(text);self.assertEqual(status,200,res);data=res['data'];self.assertEqual(data['summary']['gross_total'],150);self.assertEqual(data['summary']['processed_refunds'],20);self.assertEqual(data['summary']['order_totals_less_refunds'],130);self.assertEqual(len(data['series']),2);self.assertEqual(data['series'][1]['order_total'],0);self.assertEqual(data['total'],1)
        rows=json.loads(self.request(url+'&kind=refunds',user=2,role='super')[1])['data']['items'];self.assertEqual(len(rows),2);self.assertEqual({r['status'] for r in rows},{'pending','failed'})
        for dates in ['start=2026-02-30&end=2026-03-01','start=2026-11-02&end=2026-11-01','start=2020-01-01&end=2026-11-01']:self.assertEqual(self.request('/api/admin_financial_reports.php?'+dates,user=2,role='super')[0],400)
        self.assertEqual(self.request(url,user=4,role='marketing')[0],403)

    def test_archived_reports_are_authenticated_sanitized_and_contained(self):
        directory=self.site/'api/data/reports';directory.mkdir(parents=True,exist_ok=True);(directory/'fixture.csv').write_text('Name,Detail\n" =HYPERLINK(1)",token=private-value\n',encoding='utf-8')
        url='/api/admin_report_download.php?file=fixture.csv';status,text,_=self.request(url,user=5,role='accountant');self.assertEqual(status,200,text);self.assertIn("' =HYPERLINK",text);self.assertIn('[redacted]',text);self.assertNotIn('private-value',text)
        self.assertEqual(self.request(url,user=6,role='picker')[0],403)
        self.assertEqual(self.request('/api/admin_report_download.php?file=../fixture.csv',user=2,role='super')[0],400)

    def test_system_overview_counts_are_defined_without_raw_logs(self):
        self.content_fixture()
        status,text,_=self.request('/api/super_dashboard.php',user=2,role='super');result=json.loads(text);self.assertEqual(status,200,result)
        data=result['data'];self.assertTrue(data['runtime']['database_connected']);self.assertIn('not provider-confirmed delivery',data['definition']);self.assertNotIn('logs',data);self.assertEqual(sum(int(r['count']) for r in data['accounts']),6)
        self.assertEqual(self.request('/api/super_dashboard.php',user=3,role='store_manager')[0],403)


    def picking_fixture(self):
        self.finance_fixture()
        self.sql('CREATE TABLE staff_workflow_operations(operation_key TEXT PRIMARY KEY,actor_id INTEGER,request_hash TEXT,result_json TEXT)')
        self.sql('CREATE TABLE admin_audit_logs(id INTEGER PRIMARY KEY,actor_user_id INTEGER,actor_role TEXT,action TEXT,entity_type TEXT,entity_id TEXT,changes_json TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)')
        self.sql("INSERT INTO users(id,name,role,status) VALUES(7,'Second picker','picker','Active')")
        self.sql("INSERT INTO admin_pin_credentials(user_id,pin_hash,updated_at) VALUES(7,'fixture-placeholder',CURRENT_TIMESTAMP)")
        self.sql("INSERT INTO admin_pin_sessions(id,user_id,refresh_hash,created_at,expires_at,last_activity_at,pin_version) VALUES('fixture-session-7',7,'fixture-refresh-7',datetime('now'),datetime('now','+7 hours'),datetime('now'),1)")
        self.sql("INSERT INTO orders(id,user_id,total_amount,status,created_at) VALUES(11,1,200,'processing','2026-12-01 09:00:00'),(12,1,100,'processing','2026-12-01 10:00:00'),(13,1,100,'processing','2026-12-01 11:00:00')")
        self.sql('INSERT INTO order_items(id,order_id,product_id,quantity,price_at_purchase) VALUES(11,11,1,2,100),(12,12,1,1,100),(13,13,1,1,100)')
        (self.site/'api/test_dispatch_picking.php').write_text("<?php require __DIR__.'/../app/db.php';require __DIR__.'/../app/picking_workflow.php';pickingLock($pdo);pickingScheduleLocked($pdo);$pdo->commit();echo json_encode(['success'=>true]);")

    def picking_post(self,action,user=6,order=11,**changes):
        body={'action':action,'operation_key':uuid.uuid4().hex}
        if order is not None:
            body.update(order_id=order,expected_version=self.sql('SELECT version FROM picking_orders WHERE order_id=?',(order,))[0][0])
        body.update(changes)
        return self.tool_post('admin_picking.php',body,user=user)

    def verified_shortage_fixture(self, confirm=True, pricing=None, contact=False):
        self.picking_fixture()
        self.sql("UPDATE users SET email='buyer@example.invalid' WHERE id=1")
        if contact:
            self.sql("UPDATE users SET email_notif=1,sms_tracking=1,phone='+233200000000' WHERE id=1")
            (self.site/'origin-policy.json').write_text(json.dumps({'APP_URL':'https://shop.example.invalid'}))
        self.sql("INSERT INTO order_pricing_breakdowns(order_id,item_cents,discount_cents,tax_cents,shipping_cents) VALUES(11,20000,0,0,0)")
        if pricing:
            discount,tax,shipping=pricing
            self.sql('UPDATE order_pricing_breakdowns SET discount_cents=?,tax_cents=?,shipping_cents=? WHERE order_id=11',pricing)
            self.sql('UPDATE orders SET total_amount=?,discount_amount=? WHERE id=11',((20000-discount+tax+shipping)/100,discount/100))
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(51,1,'SAME','{}',0,5),(52,1,'UPGRADE','{}',25,5),(53,2,'WRONG-PRODUCT','{}',0,5)")
        self.assertEqual(self.picking_post('availability',order=None,mode='start')[0],200)
        self.assertEqual(self.picking_post('accept')[0],200)
        line={'line_id':11,'missing':1,'checked':True}
        status,result=self.picking_post('submit',lines=[line]);self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM picking_shortages')[0][0],0)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM notifications WHERE title='Order action required'")[0][0],0)
        self.assertEqual(self.picking_post('claim_inspection',user=2)[0],200)
        status,result=self.picking_post('inspect',user=2,lines=[{**line,'confirmed_missing':confirm}],reviewed=True)
        self.assertEqual(status,200,result)
        if confirm:return self.sql('SELECT id FROM picking_shortages')[0][0]

    def shortage_post(self, body, user=1):
        body={'operation_key':uuid.uuid4().hex,**body}
        status,text,_=self.request('/api/shortage_choices.php','POST',body,user=user,headers={'X-App-ID':'storefront'})
        return status,json.loads(text)

    def test_verified_shortage_gates_customer_message_and_same_price_replacement(self):
        sid=self.verified_shortage_fixture()
        self.assertEqual(self.sql('SELECT stage FROM picking_orders WHERE order_id=11')[0][0],'stock_hold')
        self.assertEqual(self.sql('SELECT COUNT(*) FROM picking_incidents')[0][0],0)
        status,text,_=self.request('/api/shortage_choices.php',headers={'X-App-ID':'storefront'})
        self.assertEqual(status,200,text);choice=json.loads(text)['data'][0]
        self.assertEqual(choice['credit_cents'],10000);self.assertGreaterEqual(len(choice['options']),2);self.assertNotIn('inspector_id',choice);self.assertNotIn('original_json',choice)
        self.assertEqual(self.shortage_post({'action':'replace','id':sid,'variant_id':53,'expected_topup_cents':0})[0],409)
        self.assertEqual(self.shortage_post({'action':'replace','id':sid,'variant_id':52,'expected_topup_cents':0})[0],409)
        body={'action':'replace','id':sid,'variant_id':51,'expected_topup_cents':0,'operation_key':uuid.uuid4().hex}
        for _ in range(2):self.assertEqual(self.shortage_post(body)[0],200)
        self.assertEqual(self.sql('SELECT quantity FROM order_items WHERE id=11')[0][0],1)
        self.assertEqual(self.sql('SELECT quantity,variant_id FROM order_items WHERE order_id=11 AND id<>11'),[(1,51)])
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=51')[0][0],4)
        self.assertEqual(self.sql('SELECT total_amount FROM orders WHERE id=11')[0][0],200)
        self.assertIn(self.sql('SELECT stage FROM picking_orders WHERE order_id=11')[0][0],['offered','correction_wait'])
        self.assertEqual(self.picking_post('pack',user=2,reviewed=True)[0],409)

    def test_unverified_shortage_returns_for_correction_without_customer_choice(self):
        self.verified_shortage_fixture(confirm=False)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM picking_shortages')[0][0],0)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM notifications WHERE title='Order action required'")[0][0],0)

    def test_verified_shortage_refund_credit_excludes_delivery_and_requires_real_payout(self):
        sid=self.verified_shortage_fixture(pricing=(2000,1440,3000))
        self.assertEqual(self.shortage_post({'action':'refund','id':sid})[0],200)
        self.assertEqual(self.sql('SELECT quantity FROM order_items WHERE id=11')[0][0],1)
        data=json.loads(self.request('/api/admin_refund.php?order_id=11',user=2)[1])['data']
        self.assertEqual(data['refundable'],97.2)
        self.assertEqual(self.sql('SELECT state FROM picking_shortages')[0][0],'refund_requested')
        self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES(1,2,'open',200)")
        status,result=self.finance_post('admin_refund.php',{'order_id':11,'amount':97.2,'method':'cash','note':'Verified shortage refund'})
        self.assertEqual(status,200,result)
        self.request('/api/test_dispatch_picking.php',user=2)
        self.assertEqual(self.sql('SELECT state FROM picking_shortages')[0][0],'refunded')
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=51')[0][0],5)

    def test_verified_shortage_topup_is_reserved_and_only_verified_gateway_data_releases_it(self):
        sid=self.verified_shortage_fixture()
        status,result=self.shortage_post({'action':'replace','id':sid,'variant_id':52,'expected_topup_cents':2500})
        self.assertEqual(status,200,result);ref=result['data']['reference']
        self.assertEqual(self.sql('SELECT state FROM picking_shortages')[0][0],'reserved')
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_items WHERE order_id=11')[0][0],1)
        (self.site/'api/test_shortage_payment.php').write_text("<?php require __DIR__.'/../app/db.php';require __DIR__.'/../app/picking_workflow.php';require __DIR__.'/../app/shortage_workflow.php';$b=json_decode(file_get_contents('php://input'),true);try{pickingLock($pdo);$r=shortageVerifyPayment($pdo,$b['reference'],$b['payment']);$pdo->commit();sendResponse(true,'Result',$r);}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();sendResponse(false,$e->getMessage(),null,409);}")
        self.sql("UPDATE users SET email='changed@example.invalid' WHERE id=1")
        payment={'status':'success','currency':'GHS','reference':ref,'amount':2500,'customer':{'email':'buyer@example.invalid'},'metadata':{'shortage_id':sid,'user_id':1}}
        for bad in [{**payment,'amount':1},{**payment,'currency':'USD'},{**payment,'customer':{'email':'other@example.invalid'}},{**payment,'metadata':{'shortage_id':sid,'user_id':2}}]:self.assertEqual(self.request('/api/test_shortage_payment.php','POST',{'reference':ref,'payment':bad})[0],409)
        for _ in range(2):self.assertEqual(self.request('/api/test_shortage_payment.php','POST',{'reference':ref,'payment':payment})[0],200)
        self.assertEqual(self.sql('SELECT total_amount FROM orders WHERE id=11')[0][0],225)
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=52')[0][0],4)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_items WHERE order_id=11')[0][0],2)

    def test_verified_shortage_ownership_expiry_and_late_payment_never_release_goods(self):
        sid=self.verified_shortage_fixture()
        self.assertEqual(self.shortage_post({'action':'refund','id':sid},user=2)[0],403)
        self.assertEqual(self.shortage_post({'action':'refund','id':sid},user=3)[0],403)
        self.sql('UPDATE picking_shortages SET user_id=2 WHERE id=?',(sid,))
        self.assertEqual(json.loads(self.request('/api/shortage_choices.php',headers={'X-App-ID':'storefront'})[1])['data'],[])
        self.assertEqual(self.shortage_post({'action':'refund','id':sid})[0],409)
        self.sql('UPDATE picking_shortages SET user_id=1 WHERE id=?',(sid,))
        status,result=self.shortage_post({'action':'replace','id':sid,'variant_id':52,'expected_topup_cents':2500})
        self.assertEqual(status,200,result);ref=result['data']['reference']
        self.sql("UPDATE picking_shortages SET reserved_until='2020-01-01' WHERE id=?",(sid,))
        self.request('/api/shortage_choices.php',headers={'X-App-ID':'storefront'})
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=52')[0][0],5)
        self.assertEqual(self.sql('SELECT state FROM picking_shortages')[0][0],'awaiting_customer')
        self.sql("UPDATE users SET email='buyer@example.invalid' WHERE id=1")
        (self.site/'api/test_shortage_payment.php').write_text("<?php require __DIR__.'/../app/db.php';require __DIR__.'/../app/picking_workflow.php';require __DIR__.'/../app/shortage_workflow.php';$b=json_decode(file_get_contents('php://input'),true);pickingLock($pdo);$r=shortageVerifyPayment($pdo,$b['reference'],$b['payment']);$pdo->commit();sendResponse(true,'Result',$r);")
        payment={'status':'success','currency':'GHS','reference':ref,'amount':2500,'customer':{'email':'buyer@example.invalid'},'metadata':{'shortage_id':sid,'user_id':1}}
        for _ in range(2):self.assertEqual(self.request('/api/test_shortage_payment.php','POST',{'reference':ref,'payment':payment})[0],200)
        self.assertEqual(self.sql('SELECT status FROM picking_topups')[0][0],'late_refund_due')
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_items WHERE order_id=11')[0][0],1)
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=52')[0][0],5)
        self.assertEqual(self.sql('SELECT total_amount FROM orders WHERE id=11')[0][0],200)

    def test_customer_replacement_cross_product_cheaper_balance_requires_payout_and_reinspection(self):
        sid=self.verified_shortage_fixture()
        body={'action':'replace','id':sid,'product_id':2,'variant_id':53,'expected_topup_cents':0,'expected_refund_cents':1000,'operation_key':uuid.uuid4().hex}
        self.assertEqual(self.shortage_post({**body,'expected_refund_cents':2000})[0],409)
        for _ in range(2):self.assertEqual(self.shortage_post(body)[0],200)
        self.assertEqual(self.sql('SELECT product_id,variant_id,quantity FROM order_items WHERE order_id=11 AND id<>11'),[(2,53,1)])
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=53')[0][0],4)
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=51')[0][0],5)
        self.assertEqual(self.sql('SELECT stage FROM picking_orders WHERE order_id=11')[0][0],'stock_hold')
        self.assertEqual(self.sql('SELECT state,refund_cents FROM picking_shortages')[0],('replacement_refund_requested',1000))
        quote=json.loads(self.request('/api/admin_refund.php?order_id=11',user=2)[1])['data'];self.assertEqual(quote['refundable'],10)
        self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES(1,2,'open',100)")
        status,result=self.finance_post('admin_refund.php',{'order_id':11,'amount':10,'method':'cash','note':'Replacement balance payout'});self.assertEqual(status,200,result)
        self.request('/api/test_dispatch_picking.php',user=2)
        self.assertEqual(self.sql('SELECT state FROM picking_shortages')[0][0],'replaced')
        self.assertEqual(self.picking_post('pack',user=2,reviewed=True)[0],409)
        self.assertEqual(json.loads(self.request('/api/admin_refund.php?order_id=11',user=2)[1])['data']['refundable'],0)
        self.assertEqual(self.sql('SELECT total_amount FROM orders WHERE id=11')[0][0],200)

    def test_customer_replacement_quantity_changes_use_frozen_totals_and_exact_stock(self):
        sid=self.verified_shortage_fixture();self.sql('UPDATE product_variants SET price_modifier=-60 WHERE id=53')
        body={'action':'replace','id':sid,'product_id':2,'variant_id':53,'replacement_quantity':2,'expected_topup_cents':0,'expected_refund_cents':4000}
        status,result=self.shortage_post(body);self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT quantity,price_at_purchase FROM order_items WHERE order_id=11 AND variant_id=53')[0],(2,30))
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=53')[0][0],3)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=2')[0][0],8)
        self.assertEqual(self.sql('SELECT refund_cents FROM picking_shortages')[0][0],4000)
        self.assertEqual(json.loads(self.request('/api/admin_refund.php?order_id=11',user=2)[1])['data']['refundable'],40)

    def test_customer_replacement_simple_product_and_search_are_server_validated(self):
        sid=self.verified_shortage_fixture();self.sql('DELETE FROM product_variants WHERE id=53')
        status,text,_=self.request('/api/shortage_choices.php?search=B',headers={'X-App-ID':'storefront'});self.assertEqual(status,200,text)
        opts=json.loads(text)['data'][0]['options'];self.assertTrue(opts);self.assertTrue(all(o['product_id']==2 for o in opts))
        status,result=self.shortage_post({'action':'replace','id':sid,'product_id':2,'variant_id':0,'expected_topup_cents':0,'expected_refund_cents':1000});self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT product_id,variant_id FROM order_items WHERE order_id=11 AND id<>11'),[(2,None)])

    def test_customer_shortage_outreach_is_deduplicated_reminded_and_escalated(self):
        sid=self.verified_shortage_fixture(contact=True)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notification_queue')[0][0],2)
        self.sql("UPDATE picking_shortages SET created_at='2020-01-01' WHERE id=?",(sid,))
        self.sql("UPDATE notification_queue SET created_at='2020-01-01'")
        for _ in range(2):self.assertEqual(self.request('/api/test_dispatch_picking.php',user=2)[0],200)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM notification_queue')[0][0],4)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM shortage_outreach WHERE stage='unanswered' AND channel='staff'")[0][0],1)
        self.assertTrue(all('/notifications?order_id=11' in row[0] for row in self.sql('SELECT message FROM notification_queue')))
        self.sql("UPDATE notification_queue SET status='failed'")
        self.request('/api/test_dispatch_picking.php',user=2);self.request('/api/test_dispatch_picking.php',user=2)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM shortage_outreach WHERE stage='delivery_failed'")[0][0],1)

    def test_shortage_outreach_stale_contact_or_resolved_choice_is_not_delivered(self):
        sid=self.verified_shortage_fixture(contact=True)
        (self.site/'api/test_shortage_eligibility.php').write_text("<?php require __DIR__.'/../app/db.php';require __DIR__.'/../app/shortage_outreach.php';$i=$pdo->query(\"SELECT * FROM notification_queue WHERE type='email' LIMIT 1\")->fetch(PDO::FETCH_ASSOC);sendResponse(true,'Eligibility',shortageJobEligible($pdo,$i));")
        self.assertTrue(json.loads(self.request('/api/test_shortage_eligibility.php')[1])['data'])
        self.sql("UPDATE users SET email='changed@example.invalid' WHERE id=1")
        self.assertFalse(json.loads(self.request('/api/test_shortage_eligibility.php')[1])['data'])
        self.sql("UPDATE users SET email='buyer@example.invalid' WHERE id=1")
        self.shortage_post({'action':'refund','id':sid})
        self.assertFalse(json.loads(self.request('/api/test_shortage_eligibility.php')[1])['data'])

    def test_customer_handover_code_is_private_encrypted_limited_and_single_use(self):
        self.finance_fixture();self.sql("UPDATE orders SET status='shipped' WHERE id=20")
        status,text,_=self.request('/api/handover_code.php','POST',{'order_id':20},headers={'X-App-ID':'storefront'});self.assertEqual(status,200,text);code=json.loads(text)['data']['code'];self.assertRegex(code,r'^\d{6}$')
        row=self.sql('SELECT code_hash,code_cipher FROM order_handover_codes WHERE order_id=20')[0];self.assertNotEqual(row[0],code);self.assertNotIn(code,row[1])
        self.assertEqual(self.request('/api/handover_code.php','POST',{'order_id':20},user=2)[0],403)
        self.assertEqual(self.request('/api/handover_code.php','POST',{'order_id':10},headers={'X-App-ID':'storefront'})[0],409)
        self.assertNotIn(code,self.request('/api/admin_refund.php?order_id=20',user=2)[1])
        for _ in range(5):self.assertEqual(self.tool_post('admin_orders.php',{'action':'verify_delivery','id':20,'otp':'invalid'})[0],400)
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'verify_delivery','id':20,'otp':code})[0],400)
        self.sql("UPDATE order_handover_codes SET blocked_until='2020-01-01' WHERE order_id=20")
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'verify_delivery','id':20,'otp':code})[0],200)
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'verify_delivery','id':20,'otp':code})[0],409)
        self.assertEqual(self.sql('SELECT code_cipher,verified_by FROM order_handover_codes WHERE order_id=20')[0],('',2))

    def test_staff_access_closure_blocks_existing_sessions_and_keeps_customer_and_super_access(self):
        self.picking_fixture();self.pin_fixture()
        body={'action':'policy','enabled':False,'closed':True,'weekly':[],'reason':'Shop is closed for the night','password':'OfflinePassword2026!','expected_version':0}
        status,result=self.tool_post('admin_staff_access.php',body,user=2);self.assertEqual(status,200,result)
        self.assertEqual(self.request('/api/admin_pin.php',user=6)[0],403)
        self.assertEqual(self.request('/api/admin_picking.php',user=3)[0],403)
        self.assertEqual(self.request('/api/admin_staff_access.php',user=2)[0],200)
        self.assertEqual(self.request('/api/shortage_choices.php',headers={'X-App-ID':'storefront'})[0],200)
        self.assertEqual(self.scoped_request('/api/shortage_choices.php',user=3,app='storefront')[0],200)
        self.assertTrue(self.sql('SELECT revoked_at FROM admin_pin_sessions WHERE user_id=6')[0][0])
        self.assertEqual(self.tool_post('admin_staff_access.php',{**body,'closed':False},user=2)[0],409)
        self.assertEqual(self.tool_post('admin_staff_access.php',{**body,'closed':False,'expected_version':1},user=2)[0],200)
        self.assertEqual(self.request('/api/admin_pin.php',user=6)[0],401)

    def test_staff_closure_pauses_picker_work_without_a_missed_assignment(self):
        self.picking_fixture();self.assertEqual(self.picking_post('availability',order=None,mode='start')[0],200)
        self.sql('UPDATE staff_access_policy SET closed=1 WHERE id=1');self.assertEqual(self.request('/api/test_dispatch_picking.php',user=2)[0],200)
        self.assertEqual(self.sql('SELECT available,missed_streak FROM picker_shifts WHERE user_id=6')[0],(0,0))
        self.assertEqual(self.sql('SELECT stage FROM picking_orders WHERE order_id=11')[0][0],'queued')

    def test_staff_access_weekly_boundaries_include_overnight_and_reject_invalid_windows(self):
        php="require $argv[1];$w=[['day'=>5,'start'=>'22:00','end'=>'06:00']];echo json_encode(array_map(fn($d)=>staffWithinWindow($w,new DateTimeImmutable($d)),['2026-12-04 21:59:00 UTC','2026-12-04 22:00:00 UTC','2026-12-05 05:59:00 UTC','2026-12-05 06:00:00 UTC']));"
        r=subprocess.run([str(Path(ARGS.php).resolve()),'-n','-r',php,str(ROOT/'app/staff_access.php')],capture_output=True,text=True,check=True);self.assertEqual(json.loads(r.stdout),[False,True,True,False])

    def test_staff_access_overtime_is_scoped_expiring_and_password_protected(self):
        self.picking_fixture();self.pin_fixture();self.sql('UPDATE staff_access_policy SET closed=1')
        self.assertEqual(self.request('/api/admin_staff_access.php',user=3)[0],403)
        expiry=time.strftime('%Y-%m-%dT%H:%M',time.gmtime(time.time()+3600))
        body={'action':'override','user_id':6,'weekly':None,'allowed_until':expiry,'blocked_until':None,'reason':'Approved inventory overtime','password':'wrong','expected_version':0}
        self.assertEqual(self.tool_post('admin_staff_access.php',body)[0],403)
        status,result=self.tool_post('admin_staff_access.php',{**body,'password':'OfflinePassword2026!'});self.assertEqual(status,200,result)
        (self.site/'api/test_staff_access_check.php').write_text("<?php require __DIR__.'/../app/db.php';require __DIR__.'/../app/staff_access.php';sendResponse(true,'Access',[staffAccessAllowed($pdo,6,'picker'),staffAccessAllowed($pdo,3,'store_manager'),staffAccessAllowed($pdo,2,'super')]);")
        self.assertEqual(json.loads(self.request('/api/test_staff_access_check.php')[1])['data'],[True,False,True])
        self.sql("UPDATE staff_access_overrides SET allowed_until='2020-01-01' WHERE user_id=6")
        self.assertEqual(json.loads(self.request('/api/test_staff_access_check.php')[1])['data'],[False,False,True])
        self.assertEqual(self.tool_post('admin_staff_access.php',{**body,'user_id':2,'password':'OfflinePassword2026!','expected_version':1})[0],409)

    def test_staff_closed_hours_block_password_login_refresh_and_pin_unlock(self):
        setup=self.pin_fixture()
        for column in ['ip_address VARCHAR(45)','user_agent TEXT','expires_at DATETIME','last_used_at DATETIME']:self.sql('ALTER TABLE refresh_tokens ADD COLUMN '+column)
        self.sql("UPDATE users SET email='staff@example.invalid' WHERE id=3")
        (self.site/'origin-policy.json').write_text(json.dumps({'APP_URL':'https://shop.example.invalid','ADMIN_APP_URL':'https://admin.example.invalid'}))
        headers={'Host':'admin.example.invalid','X-App-ID':'admin'}
        body={'email':'staff@example.invalid','password':setup['password']}
        status,text,cookies=self.request('/api/login.php','POST',body,user=None,headers=headers);self.assertEqual(status,200,text)
        cookie=next(v.split(';')[0] for k,v in cookies if k.lower()=='set-cookie' and v.startswith('__Host-ehub_admin_refresh_token='))
        count=self.sql('SELECT COUNT(*) FROM refresh_tokens')[0][0];self.sql('UPDATE staff_access_policy SET closed=1 WHERE id=1')
        self.assertEqual(self.request('/api/login.php','POST',body,user=None,headers=headers)[0],403)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM refresh_tokens')[0][0],count)
        self.assertEqual(self.request('/api/refresh.php','POST',user=None,headers={**headers,'Cookie':cookie})[0],403)
        self.assertEqual(self.request('/api/admin_pin.php','POST',{'action':'unlock','pin':'654321'},user=3,headers=headers)[0],403)

    def test_staff_shared_device_lock_is_password_verified_and_server_timed(self):
        self.pin_fixture();body={'action':'shared_device','shared':True,'password':'OfflinePassword2026!'}
        status,text,_=self.request('/api/admin_pin.php','POST',body,user=3);self.assertEqual(status,200,text);self.assertTrue(json.loads(text)['data']['shared_device'])
        self.sql("UPDATE admin_pin_sessions SET last_activity_at=datetime('now','-6 minutes') WHERE user_id=3")
        status,text,_=self.request('/api/admin_pin.php',user=3);self.assertEqual(status,200,text);self.assertEqual(json.loads(text)['data']['state'],'locked')
        self.assertEqual(self.request('/api/admin_pin.php','POST',{**body,'shared':False},user=3)[0],423)

    def test_picking_idle_assignment_one_task_and_inspection_packaging_gate(self):
        self.picking_fixture()
        self.assertEqual(self.picking_post('availability',order=None,mode='start')[0],200)
        self.assertEqual(self.sql("SELECT order_id FROM picking_orders WHERE stage='offered'")[0][0],11)
        self.assertEqual(self.picking_post('availability',user=7,order=None,mode='start')[0],200)
        self.assertEqual(self.sql("SELECT order_id FROM picking_orders WHERE picker_id=7 AND stage='offered'")[0][0],12)
        self.assertEqual(self.sql("SELECT stage FROM picking_orders WHERE order_id=13")[0][0],'queued')
        self.assertEqual(self.picking_post('accept',user=7)[0],409)
        self.assertEqual(self.picking_post('accept')[0],200)
        self.assertEqual(self.picking_post('dispatch',user=2,reviewed=True)[0],409)
        self.assertEqual(self.picking_post('submit',lines=[{'line_id':11,'quantity':2}])[0],200)
        self.assertEqual(self.sql("SELECT stage FROM picking_orders WHERE order_id=13")[0][0],'offered')
        self.assertEqual(self.picking_post('claim_inspection')[0],409)
        self.assertEqual(self.picking_post('claim_inspection',user=2)[0],200)
        self.assertEqual(self.picking_post('inspect',user=2,reviewed=True,reason='Checked each item and quantity',lines=[{'line_id':11,'quantity':2}])[0],200)
        self.assertEqual(self.picking_post('dispatch',user=2,reviewed=True)[0],409)
        self.assertEqual(self.picking_post('pack',user=6,reviewed=True)[0],409)
        self.assertEqual(self.picking_post('pack',user=2,reviewed=True)[0],200)
        self.assertEqual(self.picking_post('dispatch',user=2,reviewed=True)[0],200)
        self.assertEqual(self.sql('SELECT status FROM orders WHERE id=11')[0][0],'shipped')
        self.assertEqual(self.request('/api/admin_orders.php',user=6,role='picker')[0],403)
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'picker_update','id':11,'stage':'dispatched'})[0],410)

    def test_picking_timeout_requeue_pause_and_resume_preserve_workload(self):
        self.picking_fixture();self.picking_post('availability',order=None,mode='start');self.picking_post('availability',user=7,order=None,mode='start')
        self.sql("UPDATE picking_orders SET ack_deadline='2020-01-01' WHERE order_id=11")
        self.assertEqual(self.request('/api/test_dispatch_picking.php',user=2)[0],200)
        self.assertEqual(self.sql('SELECT missed_streak FROM picker_shifts WHERE user_id=6')[0][0],1)
        self.assertEqual(self.sql("SELECT stage FROM picking_orders WHERE order_id=11")[0][0],'queued')
        # The picker can receive other work, but never an immediate repeat of the same missed offer.
        active=self.sql("SELECT order_id FROM picking_orders WHERE picker_id=6 AND stage='offered'")[0][0]
        self.sql("UPDATE picking_orders SET ack_deadline='2020-01-01' WHERE order_id=?",(active,));self.request('/api/test_dispatch_picking.php',user=2)
        self.assertEqual(self.sql('SELECT available,missed_streak FROM picker_shifts WHERE user_id=6')[0],(0,2))
        workload=self.sql('SELECT assigned_units FROM picker_shifts WHERE user_id=6')[0][0]
        self.assertEqual(self.picking_post('availability',order=None,mode='resume')[0],200)
        self.assertGreaterEqual(self.sql('SELECT assigned_units FROM picker_shifts WHERE user_id=6')[0][0],workload)

    def test_picking_correction_and_reviewed_attribution_never_duplicate_incidents(self):
        self.picking_fixture();self.picking_post('availability',order=None,mode='start');self.picking_post('accept');self.picking_post('submit',lines=[{'line_id':11,'quantity':2}]);self.picking_post('claim_inspection',user=2)
        self.assertEqual(self.picking_post('inspect',user=2,reviewed=True,reason='Verified one omitted ordered item',lines=[{'line_id':11,'quantity':1}])[0],200)
        self.assertEqual(self.sql('SELECT state,kind FROM picking_incidents')[0],('pending','missing_item'))
        self.assertEqual(self.sql('SELECT stage FROM picking_orders WHERE order_id=11')[0][0],'correction_wait')
        incident=self.sql('SELECT id FROM picking_incidents')[0][0]
        self.assertEqual(self.picking_post('review_incident',order=None,user=6,incident_id=incident,reviewed=True,confirmed=True,reason='Review the evidence and finding')[0],409)
        self.assertEqual(self.picking_post('review_incident',order=None,user=2,incident_id=incident,reviewed=True,confirmed=True,reason='Verified omission before packaging')[0],200)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM picking_incidents')[0][0],1)
        # The original picker is already on order 12; correction must wait without interrupting it.
        self.assertEqual(self.sql("SELECT COUNT(*) FROM picking_orders WHERE picker_id=6 AND stage IN ('offered','picking')")[0][0],1)
        body={'action':'review_incident','operation_key':uuid.uuid4().hex,'incident_id':incident,'confirmed':False,'reviewed':True,'reason':'Changed review must not silently overwrite'}
        self.assertEqual(self.tool_post('admin_picking.php',body)[0],409)

    def test_picking_action_retry_and_stock_exception_are_not_quality_failures(self):
        self.picking_fixture();self.picking_post('availability',order=None,mode='start')
        body={'action':'accept','order_id':11,'expected_version':self.sql('SELECT version FROM picking_orders WHERE order_id=11')[0][0],'operation_key':uuid.uuid4().hex}
        self.assertEqual(self.tool_post('admin_picking.php',body,user=6)[0],200)
        self.assertEqual(self.tool_post('admin_picking.php',body,user=6)[0],200)
        self.assertEqual(self.tool_post('admin_picking.php',{**body,'order_id':12},user=6)[0],409)
        self.assertEqual(self.picking_post('shortage',line_id=11,quantity=1,reason='Physical stock count shows shortage')[0],409)
        self.assertEqual(self.picking_post('submit',lines=[{'line_id':11,'missing':1,'checked':False}])[0],409)
        self.assertEqual(self.picking_post('submit',lines=[{'line_id':11,'missing':3,'checked':True}])[0],409)
        self.assertEqual(self.picking_post('submit',lines=[{'line_id':11,'missing':1,'checked':True}])[0],200)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM picking_incidents')[0][0],0)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM picking_shortages')[0][0],0)
        self.assertEqual(self.sql('SELECT stage FROM picking_orders WHERE order_id=11')[0][0],'inspection')
        self.assertEqual(self.request('/api/admin_picking.php',user=1)[0],403)

    def test_customer_timeline_uses_recorded_events_without_staff_details(self):
        self.picking_fixture();self.picking_post('availability',order=None,mode='start');self.picking_post('accept');self.picking_post('submit',lines=[{'line_id':11,'quantity':2}])
        status,text,_=self.request('/api/orders.php?order_id=11');result=json.loads(text);self.assertEqual(status,200,result)
        progress=result['data']['progress'];self.assertEqual(progress['current'],'inspection')
        self.assertIsNone(next(s for s in progress['steps'] if s['key']=='packed')['date'])
        self.assertNotIn('picker_id',json.dumps(progress));self.assertNotIn('failure',json.dumps(progress))
        staff_status,staff_text,_=self.request('/api/admin_picking.php',user=2)
        self.assertEqual(staff_status,200,staff_text)
        staff_order=next(o for o in json.loads(staff_text)['data']['orders'] if o['order_id']==11)
        self.assertEqual(staff_order['customer_timeline'],progress)
        orders_status,orders_text,_=self.request('/api/admin_orders.php',user=2)
        self.assertEqual(orders_status,200,orders_text)
        staff_sale=next(o for o in json.loads(orders_text)['data'] if o['id']=='ORD-11')
        self.assertEqual(staff_sale['fulfilment_timeline']['steps'],progress['steps'])
        self.assertEqual(staff_sale['fulfilment_timeline']['current'],progress['current'])
        self.assertEqual(self.sql("SELECT COUNT(*) FROM notifications WHERE title='Quality check'")[0][0],1)
        self.sql("UPDATE picking_orders SET stage='correction_wait',inspection_round=1 WHERE order_id=11")
        progress=json.loads(self.request('/api/orders.php?order_id=11')[1])['data']['progress'];self.assertEqual(progress['current'],'inspection')


    def test_picking_quality_boost_and_changed_contents_require_reinspection(self):
        self.picking_fixture()
        self.sql("INSERT INTO picker_shifts(user_id,opened_at,available_since,available_seconds,assigned_units) VALUES(6,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,3600,10),(7,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,3600,10)")
        for picker in [6,7]:
            for n in range(20):self.sql("INSERT INTO picking_assignments(order_id,picker_id,shift_id,kind,assigned_at,outcome,reason) VALUES(?,?,1,'initial',CURRENT_TIMESTAMP,'inspected','Synthetic inspected history')",(100+n,picker))
        for n in range(10):self.sql("INSERT INTO picking_incidents(order_id,line_id,picker_id,kind,source,details,state,created_at) VALUES(?,?,7,'missing_item','customer','Confirmed fixture error','confirmed',CURRENT_TIMESTAMP)",(100+n,100+n))
        self.assertEqual(self.request('/api/test_dispatch_picking.php',user=2)[0],200)
        self.assertEqual(self.sql('SELECT picker_id FROM picking_orders WHERE order_id=11')[0][0],6)
        self.picking_post('accept');self.picking_post('submit',lines=[{'line_id':11,'quantity':2}]);self.picking_post('claim_inspection',user=2);self.picking_post('inspect',user=2,reviewed=True,reason='Independently verified all ordered items',lines=[{'line_id':11,'quantity':2}])
        self.sql('UPDATE order_items SET quantity=1 WHERE id=11')
        self.assertEqual(self.picking_post('pack',user=2,reviewed=True)[0],409)
        self.assertEqual(self.picking_post('claim_inspection',user=2,reason='Contents changed and need independent reinspection')[0],200)
        self.assertIsNone(self.sql('SELECT inspection_passed_at FROM picking_orders WHERE order_id=11')[0][0])

    def test_security_access_version_and_revocation_storage_fail_closed(self):
        self.assertEqual(self.request('/api/orders.php?order_id=999')[0],404)
        self.sql('UPDATE users SET auth_version=1 WHERE id=1')
        self.assertEqual(self.request('/api/check_user_status.php')[0],401)
        self.sql('UPDATE users SET auth_version=0 WHERE id=1')
        self.sql('DROP TABLE revoked_tokens')
        self.assertEqual(self.request('/api/check_user_status.php')[0],503)

    def test_security_url_tokens_are_rejected_and_internal_status_is_private(self):
        self.assertEqual(self.request('/api/invoice.php?order_id=1&token='+token(),user=None)[0],401)
        self.assertEqual(self.request('/api/status.php',user=None)[0],401)
        self.assertEqual(self.request('/api/status.php')[0],403)
        self.assertEqual(self.request('/api/auth.php','POST',{'action':'register','role':'super'},user=None)[0],410)

    def test_security_logout_revokes_access_without_clearing_other_app(self):
        access=token();h={'Authorization':'Bearer '+access,'X-App-ID':'storefront'}
        status,text,headers=self.request('/api/logout.php','POST',{},headers=h)
        self.assertEqual(status,200,text)
        self.assertEqual(self.request('/api/check_user_status.php',headers=h)[0],401)
        cookies=' '.join(v for k,v in headers if k.lower()=='set-cookie')
        self.assertNotIn('ehub_admin_session',cookies)
        self.assertNotIn('ehub_admin_refresh_token',cookies)

    def test_security_strict_jwt_claims_and_algorithm(self):
        def sign(header,claims):
            enc=lambda v:base64.urlsafe_b64encode(json.dumps(v).encode()).rstrip(b'=')
            body=enc(header)+b'.'+enc(claims)
            return (body+b'.'+base64.urlsafe_b64encode(hmac.new(SECRET,body,hashlib.sha256).digest()).rstrip(b'=')).decode()
        for claims in [{'user_id':1},{'user_id':0,'exp':int(time.time())+60},{'user_id':1,'exp':str(int(time.time())+60)}]:
            self.assertEqual(self.request('/api/check_user_status.php',headers={'Authorization':'Bearer '+sign({'alg':'HS256','typ':'JWT'},claims)})[0],401)
        self.assertEqual(self.request('/api/check_user_status.php',headers={'Authorization':'Bearer '+sign({'alg':'none','typ':'JWT'},{'user_id':1,'exp':int(time.time())+60})})[0],401)

    def test_security_reset_attempts_one_time_use_and_session_invalidation(self):
        for col in ['password_hash TEXT','login_attempts INTEGER DEFAULT 0','lockout_until TEXT','is_verified INTEGER DEFAULT 0','verification_code TEXT']:self.sql('ALTER TABLE users ADD COLUMN '+col)
        self.sql('CREATE TABLE password_resets(id INTEGER '+('AUTO_INCREMENT ' if ARGS.mysql_client else '')+'PRIMARY KEY,email TEXT,token TEXT,expires_at DATETIME,attempts INTEGER DEFAULT 0)')
        self.sql("UPDATE users SET email='reset@example.invalid' WHERE id=1")
        codehash='sha256:'+hmac.new(SECRET,b'123456',hashlib.sha256).hexdigest()
        self.sql("INSERT INTO password_resets(email,token,expires_at) VALUES(?,?,datetime('now','+10 minutes'))",('reset@example.invalid',codehash))
        body={'email':'reset@example.invalid','token':'999999','password':'ChangedPassword2026!'}
        for n in range(5):self.assertEqual(self.request('/api/reset_password.php','POST',body,user=None)[0],400)
        self.assertEqual(self.request('/api/reset_password.php','POST',{**body,'token':'123456'},user=None)[0],400)
        self.assertEqual(self.sql('SELECT auth_version FROM users WHERE id=1')[0][0],0)
        self.sql('UPDATE password_resets SET attempts=0')
        status,text,_=self.request('/api/reset_password.php','POST',{**body,'token':'123456'},user=None);self.assertEqual(status,200,text)
        self.assertEqual(self.sql('SELECT auth_version FROM users WHERE id=1')[0][0],1)
        self.assertEqual(self.request('/api/check_user_status.php')[0],401)
        self.assertEqual(self.request('/api/reset_password.php','POST',{**body,'token':'123456'},user=None)[0],400)

    def test_variant_quote_checkout_reservation_payment_and_replay(self):
        self.sql('CREATE TABLE IF NOT EXISTS product_variants(id INTEGER PRIMARY KEY,product_id INTEGER,sku VARCHAR(255),attributes TEXT,price_modifier NUMERIC,stock_quantity INTEGER)')
        self.add_coupon(value=10)
        self.assertEqual(self.coupon_quote([{'id':1,'quantity':1}])[0],200)
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(51,1,'QA-RED','{\"Color\":\"Red\"}',20,2),(52,1,'QA-BLUE','{}',-10,2),(53,2,'FOREIGN','{}',999,1)")
        items=[{'id':'1-51','quantity':1,'price':0,'variant_sku':'FORGED','selected_color':'Red'}]
        quoted,quote=self.coupon_quote(items)
        self.assertEqual(quoted,200,quote);self.assertEqual(quote['data']['discountAmount'],12)
        result=self.checkout(items=items)
        order=result['order_id']
        self.assertEqual(self.sql('SELECT product_id,variant_id,variant_sku,quantity,price_at_purchase FROM order_items WHERE order_id=?',(order,)),[(1,51,'QA-RED',1,120)])
        self.assertEqual(self.request('/api/orders.php','POST',{'items':[{'id':1,'variant_id':51,'quantity':2}],'pickup_location_id':1})[0],400)
        self.assertEqual(self.request('/api/orders.php','POST',{'items':[{'id':1,'variant_id':53,'quantity':1}],'pickup_location_id':1})[0],400)
        self.assertEqual(self.request('/api/orders.php','POST',{'items':[{'id':1,'variant_id':52,'quantity':19}],'pickup_location_id':1})[0],400)
        self.sql('UPDATE test_gateway SET amount=12000')
        self.assertEqual(self.request('/api/verify_payment.php','POST',{'reference':result['payment_reference'],'order_id':order})[0],200)
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=51')[0][0],1)
        before=self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0]
        self.request('/api/verify_payment.php','POST',{'reference':result['payment_reference'],'order_id':order})
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],before)
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=51')[0][0],1)

    def test_security_verification_expiry_attempts_and_single_use(self):
        for column in ['ip_address VARCHAR(45)','user_agent TEXT','expires_at DATETIME','last_used_at DATETIME']:
            self.sql('ALTER TABLE refresh_tokens ADD COLUMN '+column)
        for col in ['verification_code TEXT','verification_expires_at DATETIME','verification_attempts INTEGER DEFAULT 0','is_verified INTEGER DEFAULT 0','push_notif INTEGER DEFAULT 1','theme TEXT']:self.sql('ALTER TABLE users ADD COLUMN '+col)
        codehash='sha256:'+hmac.new(SECRET,b'123456',hashlib.sha256).hexdigest()
        self.sql("UPDATE users SET verification_code=?,verification_expires_at=datetime('now','+10 minutes') WHERE id=1",(codehash,))
        for n in range(5):self.assertEqual(self.request('/api/verify.php','POST',{'user_id':1,'code':'999999'},user=None)[0],400)
        self.assertEqual(self.request('/api/verify.php','POST',{'user_id':1,'code':'123456'},user=None)[0],400)
        self.sql("UPDATE users SET verification_attempts=0,verification_expires_at=datetime('now','-1 minute') WHERE id=1")
        self.assertEqual(self.request('/api/verify.php','POST',{'user_id':1,'code':'123456'},user=None)[0],400)
        self.sql("UPDATE users SET verification_attempts=0,verification_expires_at=datetime('now','+10 minutes') WHERE id=1")
        status,text,_=self.request('/api/verify.php','POST',{'user_id':1,'code':'123456'},user=None);self.assertEqual(status,200,text)
        self.assertEqual(self.sql('SELECT is_verified,verification_code FROM users WHERE id=1'),[(1,None)])
        self.assertEqual(self.request('/api/verify.php','POST',{'user_id':1,'code':'123456'},user=None)[0],400)

    def test_security_rate_limit_ignores_spoofed_forwarded_ips(self):
        for n in range(4):self.assertEqual(self.request('/api/forgot_password.php','POST',{},user=None,headers={'X-Forwarded-For':f'198.51.100.{n}'})[0],400)
        self.assertEqual(self.request('/api/forgot_password.php','POST',{},user=None,headers={'X-Forwarded-For':'203.0.113.222'})[0],429)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM security_request_limits')[0][0],1)

    def test_webhook_retry_charge_requires_exact_currency_amount_and_owner(self):
        order=self.checkout()
        data={'reference':order['payment_reference'],'amount':10000,'currency':'GHS','status':'success','customer':{'email':'customer@example.invalid'},'metadata':{'user_id':1}}
        def retry(changes):return self.request('/api/test_webhook_retry.php','POST',{'event':'charge.success','data':{**data,**changes}})
        for changes in [{'currency':'USD'},{'amount':9995},{'amount':'10000.5'},{'metadata':{'user_id':2}},{'status':'pending'}]:
            status,text,_=retry(changes);self.assertEqual(status,400,text)
            self.assertEqual(self.sql('SELECT status FROM orders WHERE id=?',(order['order_id'],))[0][0],'pending')
            self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],10)
        self.assertEqual(retry({})[0],200)
        self.assertEqual(retry({})[0],200)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],9)

    def test_webhook_retry_refund_uses_exact_request_and_never_reverses_final_status(self):
        self.finance_fixture();self.received_return()
        self.sql("INSERT INTO refunds(id,order_id,amount,method,status,approved_by,gateway_request_ref) VALUES (7,10,75,'paystack','pending',2,'ec-refund-exact')")
        def retry(ref,amount=7500,event='refund.processed'):
            return self.request('/api/test_webhook_retry.php','POST',{'event':event,'data':{'id':9001,'reference':ref,'amount':amount,'currency':'GHS'}})
        self.assertEqual(retry('original-payment')[0],400)
        self.assertEqual(retry('ec-refund-exact',7400)[0],400)
        self.assertEqual(self.sql('SELECT status FROM refunds WHERE id=7')[0][0],'pending')
        self.assertEqual(retry('ec-refund-exact')[0],200)
        self.assertEqual(retry('ec-refund-exact',7500,'refund.failed')[0],400)
        self.assertEqual(self.sql('SELECT status FROM refunds WHERE id=7')[0][0],'processed')

    def variant_return_fixture(self):
        self.finance_fixture()
        self.sql('DELETE FROM order_items WHERE order_id=10')
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(501,1,'SENSOR-PRO','{\"grade\":\"Pro\"}',20,1),(502,1,'SENSOR-LITE','{\"grade\":\"Lite\"}',-20,1)")
        self.sql("INSERT INTO order_items(id,order_id,product_id,quantity,price_at_purchase,variant_id,variant_sku) VALUES(101,10,1,1,120,501,'SENSOR-PRO'),(102,10,1,1,80,502,'SENSOR-LITE')")
        self.sql('UPDATE orders SET total_amount=180 WHERE id=10')
        self.sql('UPDATE products SET stock_quantity=8 WHERE id=1')

    def test_exact_variant_return_reserves_identifies_and_restocks_once(self):
        self.variant_return_fixture()
        body={'order_id':10,'items':[{'order_item_id':101,'quantity':1}],'reason':'Pro sensor received with damaged connector','idempotency_key':'customer-variant-return'}
        self.assertEqual(self.tool_post('customer_return_request.php',{**body,'items':[{'product_id':1,'quantity':1}]},1)[0],409)
        self.assertEqual(self.tool_post('customer_return_request.php',{**body,'items':[{'order_item_id':999,'quantity':1}]},1)[0],409)
        self.assertEqual(self.tool_post('customer_return_request.php',body,3)[0],409)
        status,result=self.tool_post('customer_return_request.php',body,1);self.assertEqual(status,200,result);rid=result['data']['return_ids'][0]
        self.assertEqual(self.tool_post('customer_return_request.php',body,1)[0],200)
        self.assertEqual(self.sql('SELECT order_item_id,quantity FROM order_returns'),[(101,1)])
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],8)
        self.assertEqual(self.tool_post('customer_return_request.php',{**body,'idempotency_key':'another'},1)[0],409)
        approval={'action':'approve','return_id':rid,'order_item_id':101,'received_confirmed':True,'restock':True,'reason':'Inspected correct Pro variant, safe to resell','idempotency_key':'inspected-pro-return'}
        self.assertEqual(self.tool_post('admin_returns.php',{**approval,'order_item_id':102})[0],409)
        self.assertEqual(self.tool_post('admin_returns.php',approval,6)[0],403)
        self.assertEqual(self.tool_post('admin_returns.php',approval)[0],200)
        self.assertEqual(self.tool_post('admin_returns.php',approval)[0],200)
        self.assertEqual(self.sql('SELECT id,stock_quantity FROM product_variants ORDER BY id'),[(501,2),(502,1)])
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],9)
        quote=json.loads(self.request('/api/admin_refund.php?order_id=10',user=2)[1])['data']
        self.assertEqual(quote['confirmed_return_value'],108)

    def test_legacy_variant_request_needs_inspector_identity_and_preserves_other_requests(self):
        self.variant_return_fixture()
        self.sql("INSERT INTO order_returns(id,order_id,product_id,quantity,reason,status,restock) VALUES(7,10,1,1,'Old unspecified variant request','pending',0)")
        self.sql("INSERT INTO order_returns(id,order_id,product_id,order_item_id,quantity,reason,status,restock) VALUES(8,10,1,102,1,'Separate Lite request','pending',0)")
        body={'action':'approve','return_id':7,'received_confirmed':True,'restock':False,'reason':'Pro sensor identified and quarantined'}
        self.assertEqual(self.finance_post('admin_returns.php',body)[0],409)
        self.assertEqual(self.finance_post('admin_returns.php',{**body,'order_item_id':102})[0],409)
        self.assertEqual(self.finance_post('admin_returns.php',{**body,'order_item_id':101})[0],200)
        self.assertEqual(self.sql('SELECT id,order_item_id,status FROM order_returns ORDER BY id'),[(7,101,'processed'),(8,102,'pending')])
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],8)
        self.assertEqual(json.loads(self.request('/api/admin_refund.php?order_id=10',user=2)[1])['data']['confirmed_return_value'],108)

    def test_variant_return_missing_catalog_rolls_back_and_legacy_refunds_are_conservative(self):
        self.variant_return_fixture()
        body={'action':'create','order_id':10,'items':[{'order_item_id':101,'quantity':1}],'received_confirmed':True,'restock':True,'reason':'Resellable goods inspected'}
        self.sql("UPDATE product_variants SET sku='REASSIGNED' WHERE id=501")
        self.assertEqual(self.finance_post('admin_returns.php',body)[0],409)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_returns')[0][0],0)
        self.sql('DELETE FROM product_variants WHERE id=501')
        self.assertEqual(self.finance_post('admin_returns.php',body)[0],409)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_returns')[0][0],0)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],8)
        self.assertEqual(self.finance_post('admin_returns.php',{**body,'restock':False})[0],200)
        self.assertEqual(self.sql('SELECT order_item_id,restock FROM order_returns'),[(101,0)])
        self.sql("DELETE FROM order_returns")
        self.sql("INSERT INTO order_returns(order_id,product_id,quantity,status,reason) VALUES(10,1,1,'processed','Historical unassigned receipt')")
        self.assertEqual(json.loads(self.request('/api/admin_refund.php?order_id=10',user=2)[1])['data']['confirmed_return_value'],72)

    def test_multi_variant_receipt_is_atomic_and_each_variant_is_restocked_once(self):
        self.variant_return_fixture()
        body={'action':'create','order_id':10,'items':[{'order_item_id':101,'quantity':1},{'order_item_id':102,'quantity':1}],'received_confirmed':True,'restock':True,'reason':'Both sensor variants independently inspected','idempotency_key':'both-variants-received'}
        self.sql('DELETE FROM product_variants WHERE id=502')
        self.assertEqual(self.tool_post('admin_returns.php',body)[0],409)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM order_returns')[0][0],0)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],8)
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants WHERE id=501')[0][0],1)
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(502,1,'SENSOR-LITE','{}',-20,1)")
        status,result=self.tool_post('admin_returns.php',body);self.assertEqual(status,200,result)
        self.assertEqual(len(result['data']['return_ids']),2)
        self.assertEqual(self.tool_post('admin_returns.php',body)[0],200)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],10)
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants ORDER BY id'),[(2,),(2,)])
        self.assertEqual(json.loads(self.request('/api/admin_refund.php?order_id=10',user=2)[1])['data']['confirmed_return_value'],180)

    def test_customer_staff_journey_checkout_to_inspection_handover_return_and_cash_refund(self):
        self.picking_fixture();self.sql("UPDATE orders SET status='cancelled'")
        self.add_coupon(value=10)
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(501,1,'SENSOR-PRO','{}',20,2),(502,1,'SENSOR-STD','{}',0,2)")
        order=self.checkout(items=[{'id':1,'variant_id':501,'quantity':1},{'id':1,'variant_id':502,'quantity':1}],coupon_code='ADMIN10')
        oid=order['order_id'];self.assertEqual(self.sql('SELECT total_amount,status FROM orders WHERE id=?',(oid,))[0],(198,'pending'))
        self.sql('UPDATE test_gateway SET amount=19800')
        status,text,_=self.request('/api/verify_payment.php','POST',{'reference':order['payment_reference'],'order_id':oid});self.assertEqual(status,200,text)
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],8)
        self.assertEqual(self.picking_post('availability',order=None,mode='start')[0],200)
        self.assertEqual(self.picking_post('accept',order=oid)[0],200)
        lines=[{'line_id':i,'quantity':q} for i,q in self.sql('SELECT id,quantity FROM order_items WHERE order_id=? ORDER BY id',(oid,))]
        self.assertEqual(self.picking_post('submit',order=oid,lines=lines)[0],200)
        self.assertEqual(self.picking_post('claim_inspection',order=oid)[0],409)
        self.assertEqual(self.picking_post('claim_inspection',order=oid,user=2)[0],200)
        self.assertEqual(self.picking_post('pack',order=oid,user=2,reviewed=True)[0],409)
        self.assertEqual(self.picking_post('inspect',order=oid,user=2,reviewed=True,reason='Independently checked both sensor variants and quantities',lines=lines)[0],200)
        self.assertEqual(self.picking_post('pack',order=oid,user=2,reviewed=True)[0],200)
        self.assertEqual(self.picking_post('dispatch',order=oid,user=2,reviewed=True)[0],200)
        otp=json.loads(self.request('/api/handover_code.php','POST',{'order_id':oid},headers={'X-App-ID':'storefront'})[1])['data']['code']
        self.assertEqual(self.tool_post('admin_orders.php',{'action':'verify_delivery','id':oid,'otp':'wrong'})[0],400)
        status,result=self.tool_post('admin_orders.php',{'action':'verify_delivery','id':oid,'otp':otp});self.assertEqual(status,200,result)
        progress=json.loads(self.request('/api/orders.php?order_id='+str(oid))[1])['data']['progress'];self.assertEqual(progress['current'],'delivered')
        choices=json.loads(self.request('/api/customer_return_request.php?select_items=1&order_id='+str(oid))[1])['data']['items']
        premium=next(l for l in choices if l['variant_sku']=='SENSOR-PRO')
        request={'order_id':oid,'items':[{'order_item_id':premium['order_item_id'],'quantity':1}],'reason':'Pro connector failed after collection'}
        status,result=self.tool_post('customer_return_request.php',request,1);self.assertEqual(status,200,result);rid=result['data']['return_ids'][0]
        approval={'action':'approve','return_id':rid,'order_item_id':premium['order_item_id'],'received_confirmed':True,'restock':False,'reason':'Fault confirmed, Pro sensor quarantined','idempotency_key':'journey-inspection'}
        self.assertEqual(self.tool_post('admin_returns.php',approval)[0],200)
        self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES(1,2,'open',500)")
        refund={'order_id':oid,'amount':108,'method':'cash','note':'Inspected Pro return paid in cash','idempotency_key':'journey-cash-refund'}
        self.assertEqual(self.tool_post('admin_refund.php',refund)[0],200);self.assertEqual(self.tool_post('admin_refund.php',refund)[0],200)
        self.assertEqual(self.sql("SELECT COUNT(*),SUM(amount) FROM pos_ledger WHERE transaction_type='refund'")[0],(1,108))
        self.assertEqual(self.sql('SELECT stock_quantity FROM products WHERE id=1')[0][0],8)
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants ORDER BY id'),[(1,),(1,)])

    def picture_review_fixture(self):
        self.review_pickup_fixture();self.sql('DELETE FROM product_reviews')
        self.sql("INSERT INTO orders(id,user_id,status) VALUES(90,1,'delivered')")
        self.sql('INSERT INTO order_items(order_id,product_id,quantity,price_at_purchase) VALUES(90,1,1,100)')
        program='$i=imagecreatetruecolor(4,4);ob_start();imagejpeg($i);echo base64_encode(ob_get_clean()."<?php secret_tail ?>");'
        image=subprocess.run(self.php+['-r',program],capture_output=True,text=True,check=True).stdout
        return 'data:image/jpeg;base64,'+image

    def test_review_pictures_limit_verified_purchase_reencoding_and_display(self):
        image=self.picture_review_fixture();body={'product_id':1,'rating':5,'comment':'Accurate sensor with useful connectors','images':[image]*3}
        self.assertEqual(self.tool_post('reviews.php',body,3)[0],403)
        self.assertEqual(self.tool_post('reviews.php',{**body,'images':[image]*4},1)[0],400)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM product_review_images')[0][0],0)
        status,result=self.tool_post('reviews.php',body,1);self.assertEqual(status,200,result)
        review=json.loads(self.request('/api/reviews.php?product_id=1',user=None)[1])['data']['reviews'][0]
        self.assertEqual(len(review['images']),3)
        for picture in review['images']:
            status,text,headers=self.request('/api/'+picture['url'],user=None);self.assertEqual(status,200)
            self.assertIn(('Content-Type','image/jpeg'),headers)
        for filename, in self.sql('SELECT filename FROM product_review_images'):
            data=(self.site/'api/data/review_images'/filename).read_bytes();self.assertTrue(data.startswith(b'\xff\xd8'));self.assertNotIn(b'secret_tail',data)
        self.assertEqual(self.request('/api/review_image.php?id=../app/config.php',user=None)[0],404)

    def test_review_picture_replace_preserve_remove_and_hidden_visibility(self):
        image=self.picture_review_fixture();body={'product_id':1,'rating':4,'comment':'Review with a measured result','images':[image]*3}
        self.assertEqual(self.tool_post('reviews.php',body,1)[0],200)
        before=self.sql('SELECT id,filename FROM product_review_images ORDER BY position')
        self.assertEqual(self.tool_post('reviews.php',{k:v for k,v in body.items() if k!='images'},1)[0],200)
        self.assertEqual(self.sql('SELECT id,filename FROM product_review_images ORDER BY position'),before)
        old=json.loads(self.request('/api/admin_reviews.php',user=2)[1])['data']['items'][0]
        self.assertEqual(self.tool_post('reviews.php',{**body,'images':[image]},1)[0],200)
        self.sql('UPDATE product_reviews SET created_at=? WHERE id=?',(old['created_at'],old['id']))
        self.assertEqual(self.tool_post('admin_reviews.php',{'action':'hide','id':old['id'],'expected_version':old['version'],'reviewed':True,'reason':'Review photos changed during moderation'})[0],409)
        current=json.loads(self.request('/api/admin_reviews.php',user=2)[1])['data']['items'][0]
        self.assertEqual(len(current['images']),1)
        self.assertTrue(all(not(self.site/'api/data/review_images'/name).exists() for _,name in before))
        self.assertEqual(self.tool_post('admin_reviews.php',{'action':'hide','id':current['id'],'expected_version':current['version'],'reviewed':True,'reason':'Contains unrelated private information'})[0],200)
        url='/api/'+current['images'][0]['url']
        self.assertEqual(self.request(url,user=None)[0],404)
        self.assertEqual(self.request(url,user=4)[0],404)
        self.assertEqual(self.request(url,user=2)[0],200)
        self.assertEqual(json.loads(self.request('/api/reviews.php?product_id=1',user=None)[1])['data']['reviews'],[])
        self.assertEqual(self.tool_post('reviews.php',{**body,'images':[]},1)[0],200)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM product_review_images')[0][0],0)
        self.assertEqual(self.sql('SELECT is_hidden FROM product_reviews')[0][0],1)

    def test_review_picture_invalid_payload_and_transaction_failure_leave_no_files(self):
        image=self.picture_review_fixture();body={'product_id':1,'rating':4,'comment':'Attachment validation check','images':[image]}
        for images in [[image]*4,['https://example.invalid/a.jpg'],['data:image/png;base64,PGh0bWw+']]:
            self.assertEqual(self.tool_post('reviews.php',{**body,'images':images},1)[0],400)
        self.sql("CREATE TRIGGER fail_review_photo BEFORE INSERT ON product_review_images BEGIN SELECT RAISE(ABORT,'fixture write failure'); END")
        self.assertEqual(self.tool_post('reviews.php',body,1)[0],500)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM product_reviews')[0][0],0)
        self.assertEqual(list((self.site/'api/data/review_images').glob('*.jpg')),[])

    def test_color_variant_identity_prices_cart_and_orders_are_canonical(self):
        self.admin_tool_fixture();self.add_coupon(value=10)
        self.sql("UPDATE products SET colors=? WHERE id=1",(json.dumps(['Red','Blue']),))
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(501,1,'RED-128',?,20,2),(502,1,'BLUE-128',?,-20,2)",(json.dumps({'Color':'Red','capacity':'128 GB'}),json.dumps({'colour':'Blue','capacity':'128 GB'})))
        for line in [{'id':1,'variant_id':501,'quantity':1,'selected_color':'Blue'},{'id':1,'variant_id':501,'quantity':1,'selectedColor':'Invented'},{'id':1,'variant_id':501,'quantity':1,'selected_color':[]},{'id':1,'variant_id':501,'quantity':1,'selected_color':'Red','selectedColor':'Blue'}]:
            self.assertEqual(self.coupon_quote([line])[0],400,line)
            self.assertEqual(self.request('/api/orders.php','POST',{'items':[line],'pickup_location_id':1})[0],400,line)
        items=[{'id':1,'variant_id':501,'quantity':1},{'id':1,'variant_id':502,'quantity':1,'selectedColor':'blue','selected_attributes':{'color':'Red'},'price':1}]
        status,quote=self.coupon_quote(items);self.assertEqual(status,200,quote);self.assertEqual(quote['data']['discountAmount'],20)
        order=self.checkout(items=items)
        rows=self.sql('SELECT variant_id,selected_color,price_at_purchase,selected_attributes FROM order_items WHERE order_id=? ORDER BY variant_id',(order['order_id'],))
        self.assertEqual([(r[0],r[1],r[2]) for r in rows],[(501,'Red',120),(502,'Blue',80)]);self.assertEqual(json.loads(rows[1][3])['colour'],'Blue')
        self.assertEqual(self.request('/api/cart_sync.php','POST',{'cart':[{'id':'1-502','variant_id':502,'quantity':1,'selectedColor':'blue'}]})[0],200)
        line=json.loads(self.request('/api/cart_sync.php')[1])['cart'][0];self.assertEqual((line['selectedColor'],line['selected_color'],line['price'],line['unavailable']),('Blue','Blue',80,False))
        self.assertEqual(self.request('/api/cart_sync.php','POST',{'cart':[{'id':'1-501','variant_id':501,'quantity':1,'selectedColor':'Blue'}]})[0],200)
        self.assertTrue(json.loads(self.request('/api/cart_sync.php')[1])['cart'][0]['unavailable'])

    def test_fixed_color_and_unconfigured_multicolor_products_are_enforced(self):
        self.add_coupon();self.sql('UPDATE products SET colors=? WHERE id=1',(json.dumps(['Purple']),))
        self.assertEqual(self.coupon_quote([{'id':1,'quantity':1,'selected_color':'Purple'}])[0],200)
        self.assertEqual(self.coupon_quote([{'id':1,'quantity':1,'selected_color':'Blue'}])[0],400)
        order=self.checkout();self.assertEqual(self.sql('SELECT selected_color FROM order_items WHERE order_id=?',(order['order_id'],)),[('Purple',)])
        self.sql('UPDATE products SET colors=? WHERE id=1',(json.dumps(['Red','Blue']),))
        self.assertEqual(self.coupon_quote([{'id':1,'quantity':1,'selected_color':'Red'}])[0],400)
        self.assertEqual(self.request('/api/orders.php','POST',{'items':[{'id':1,'quantity':1}],'pickup_location_id':1})[0],400)
        self.sql("INSERT INTO product_variants(id,product_id,attributes,price_modifier,stock_quantity) VALUES(5,1,'{}',0,5)")
        self.assertEqual(self.coupon_quote([{'id':1,'variant_id':5,'quantity':1}])[0],400)

    def test_admin_color_configuration_requires_all_variants_and_accepts_fixed_color(self):
        self.admin_tool_fixture()
        for changes in [{'colors':json.dumps(['Red','Blue'])},{'variants':[{'sku':'R','attributes':{'color':'Red'},'stock_quantity':2},{'sku':'B','attributes':{},'stock_quantity':2}]},{'variants':[{'attributes':{'color':['Red']},'stock_quantity':2}]},{'variants':[{'attributes':{'Color':'Red','colour':'Blue'},'stock_quantity':2}]}]:
            self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(**changes))[0],400,changes)
        status,result=self.tool_post('admin_products.php',self.catalog_payload(colors=json.dumps(['Red','Blue']),status='inactive'));self.assertEqual(status,200,result)
        variants=[{'sku':'R','attributes':{'color':'Red','capacity':'128 GB'},'price_modifier':5,'stock_quantity':2},{'sku':'B','attributes':{'color':'Blue','capacity':'128 GB'},'price_modifier':-5,'stock_quantity':2}]
        status,result=self.tool_post('admin_products.php',self.catalog_payload(expected_version=1,colors=json.dumps(['Red','Blue']),variants=variants));self.assertEqual(status,200,result)
        self.assertEqual(len(self.sql('SELECT id FROM product_variants WHERE product_id=1')),2)

    def test_purchased_variant_color_cannot_be_retagged(self):
        self.admin_tool_fixture()
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(51,1,'RED',?,0,5)",(json.dumps({'Color':'Red'}),))
        self.sql("INSERT INTO orders(id,user_id,status) VALUES(99,1,'delivered')")
        self.sql("INSERT INTO order_items(order_id,product_id,quantity,price_at_purchase,variant_id,selected_color) VALUES(99,1,1,100,51,'Red')")
        variant={'id':51,'sku':'RED','attributes':{'color':'Blue'},'stock_quantity':5,'price_modifier':0}
        self.assertEqual(self.tool_post('admin_products.php',self.catalog_payload(variants=[variant]))[0],409)
        self.assertEqual(json.loads(self.sql('SELECT attributes FROM product_variants WHERE id=51')[0][0]),{'Color':'Red'})
        variant['attributes']={'Color':'Red'}
        status,result=self.tool_post('admin_products.php',self.catalog_payload(variants=[variant]));self.assertEqual(status,200,result)

    def test_legacy_purchased_colorless_variant_can_be_retired_during_configuration(self):
        self.admin_tool_fixture();self.add_coupon()
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(51,1,'LEGACY','{}',0,5)")
        self.sql("INSERT INTO orders(id,user_id,status) VALUES(99,1,'delivered')")
        self.sql("INSERT INTO order_items(order_id,product_id,quantity,price_at_purchase,variant_id) VALUES(99,1,1,100,51)")
        variants=[{'id':51,'sku':'LEGACY','attributes':{},'stock_quantity':0},{'sku':'RED','attributes':{'color':'Red'},'stock_quantity':5}]
        status,result=self.tool_post('admin_products.php',self.catalog_payload(colors=json.dumps(['Red']),variants=variants));self.assertEqual(status,200,result)
        self.assertEqual(self.coupon_quote([{'id':1,'variant_id':51,'quantity':1}])[0],400)
        new_id=self.sql("SELECT id FROM product_variants WHERE sku='RED'")[0][0]
        self.assertEqual(self.coupon_quote([{'id':1,'variant_id':new_id,'quantity':1}])[0],200)
        self.assertEqual(self.sql('SELECT variant_id FROM order_items WHERE order_id=99'),[(51,)])

    def test_pos_color_variants_reject_mismatch_and_record_catalog_color(self):
        self.finance_fixture();self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES (1,2,'open',100)")
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(51,1,'BLUE',?,25,3)",(json.dumps({'color':'Blue'}),))
        base={'action':'quote','items':[{'id':1,'variant_id':51,'quantity':1,'selected_color':'Red'}],'discount_amount':0,'shift_id':1}
        self.assertEqual(self.finance_post('pos_checkout.php',base)[0],409)
        sale={**base,'action':'sale','items':[{'id':1,'variant_id':51,'quantity':1}],'payment_method':'cash','cash_received':125,'expected_total_cents':12500,'idempotency_key':uuid.uuid4().hex}
        status,result=self.tool_post('pos_checkout.php',sale);self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT variant_id,selected_color,price_at_purchase FROM order_items WHERE order_id=?',(result['data']['order_id'],)),[(51,'Blue',125)])

    def test_pos_variant_prices_stock_and_purchased_identity_are_authoritative(self):
        self.finance_fixture();self.sql("INSERT INTO pos_shifts(id,cashier_id,status,opening_cash) VALUES (1,2,'open',100)")
        self.sql("UPDATE products SET price=100,discount_percent=20,sale_ends_at='2099-01-01' WHERE id=1")
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(51,1,'PRO','{}',50,2),(52,1,'LITE','{}',-25,2)")
        base={'action':'quote','items':[{'id':1,'variant_id':51,'quantity':1,'price':1},{'id':1,'variant_id':52,'quantity':1,'price':999}],'discount_amount':0,'notes':'Variant counter sale','shift_id':1}
        status,result=self.finance_post('pos_checkout.php',base);self.assertEqual(status,200,result);self.assertEqual(result['data']['total_cents'],18000)
        for items in [[{'id':1,'quantity':1}],[{'id':1,'variant_id':51,'quantity':3}],[{'id':1,'variant_id':999,'quantity':1}],[{'id':1,'variant_id':51,'quantity':2,'selected_color':'red'},{'id':1,'variant_id':51,'quantity':2,'selected_color':'blue'}]]:
            self.assertEqual(self.finance_post('pos_checkout.php',{**base,'items':items})[0],409)
        sale={**base,'action':'sale','payment_method':'cash','cash_received':200,'expected_total_cents':18000,'idempotency_key':uuid.uuid4().hex}
        status,result=self.tool_post('pos_checkout.php',sale);self.assertEqual(status,200,result)
        self.assertEqual(self.sql('SELECT variant_id,variant_sku,price_at_purchase FROM order_items WHERE order_id=? ORDER BY variant_id',(result['data']['order_id'],)),[(51,'PRO',120),(52,'LITE',60)])
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants ORDER BY id'),[(1,),(1,)])
        self.assertEqual(self.tool_post('pos_checkout.php',sale)[0],200)
        self.assertEqual(self.sql('SELECT stock_quantity FROM product_variants ORDER BY id'),[(1,),(1,)])

    def test_variant_full_prices_receive_consistent_discounts_cart_quotes_and_checkout(self):
        self.admin_tool_fixture();self.add_coupon(value=10)
        self.sql("UPDATE products SET price=100,discount_percent=20,sale_ends_at='2099-01-01' WHERE id=1")
        self.sql("INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(51,1,'PRO','{}',50,3),(52,1,'LITE','{}',-25,3)")
        status,missing=self.coupon_quote([{'id':1,'quantity':1}]);self.assertEqual(status,400,missing)
        items=[{'id':1,'variant_id':51,'quantity':1,'price':1},{'id':1,'variant_id':52,'quantity':1,'price':999}]
        status,quote=self.coupon_quote(items);self.assertEqual(status,200,quote);self.assertEqual(quote['data']['discountAmount'],18)
        order=self.checkout(items=items,coupon_code='ADMIN10')
        self.assertEqual(self.sql('SELECT variant_id,price_at_purchase FROM order_items WHERE order_id=? ORDER BY variant_id',(order['order_id'],)),[(51,120),(52,60)])
        self.assertEqual(self.sql('SELECT total_amount FROM orders WHERE id=?',(order['order_id'],))[0][0],162)
        cart=[{'id':'1-51','product_id':1,'variant_id':51,'quantity':1,'price':1},{'id':'1-52','product_id':1,'variant_id':52,'quantity':1,'price':999}]
        self.assertEqual(self.request('/api/cart_sync.php','POST',{'cart':cart})[0],200)
        priced=json.loads(self.request('/api/cart_sync.php')[1])['cart'];self.assertEqual([line['price'] for line in priced],[120,60])

    def corporate_fixture(self):
        self.sql('CREATE TABLE corporate_requests(id INTEGER PRIMARY KEY,user_id INT,status TEXT DEFAULT "requested",body_json TEXT,created_at TEXT,updated_at TEXT)')
        self.sql('CREATE TABLE corporate_documents(id INTEGER PRIMARY KEY,request_id INT,user_id INT,kind TEXT,state TEXT DEFAULT "draft",document_number TEXT UNIQUE,source_document_id INT UNIQUE,body_json TEXT,total_cents INT,version INT DEFAULT 1,created_by INT,issued_by INT,created_at TEXT,issued_at TEXT,responded_at TEXT)')
        self.sql('CREATE TABLE corporate_document_events(id INTEGER PRIMARY KEY,document_id INT,request_id INT,actor_id INT,action TEXT,reason TEXT,created_at TEXT)')
        self.sql('CREATE TABLE corporate_operations(operation_key TEXT PRIMARY KEY,actor_id INT,request_hash TEXT,result_json TEXT,created_at TEXT)')

    def corporate_post(self,body,user=2):
        return self.tool_post('corporate_documents.php',{'operation_key':uuid.uuid4().hex,**body},user=user)

    def corporate_body(self,**changes):
        return {'action':'save','institution':'Example School <script>alert(1)</script>','contact':'Procurement Officer','email':'buyer@example.invalid','phone':'','address':'Accra, Ghana','reference':'PO-TEST','valid_until':time.strftime('%Y-%m-%d',time.gmtime(time.time()+14*86400)),'terms':'Payment before fulfilment.','notes':'Synthetic procurement document.','discount':'10.00','shipping':'5.00','lines':[{'description':'Precision sensor','code':'S-01','quantity':'2','unit_price':'100.00'}],**changes}

    def test_corporate_review_issue_accept_invoice_and_retries_do_not_move_stock_or_money(self):
        self.corporate_fixture();before=self.sql('SELECT id,stock_quantity FROM products ORDER BY id')
        request={**self.corporate_body(),'action':'request','requirements':'2 precision sensors','operation_key':uuid.uuid4().hex}
        status,result=self.tool_post('corporate_documents.php',request,user=1);self.assertEqual(status,200,result);rid=result['data']['request_id']
        self.assertEqual(self.tool_post('corporate_documents.php',request,user=1)[1]['data']['request_id'],rid)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM corporate_requests')[0][0],1)
        (self.site/'test-settings.json').write_text(json.dumps({'vatRate':10}))
        status,result=self.corporate_post(self.corporate_body(request_id=rid,total_cents=1));self.assertEqual(status,200,result);did=result['data']['document_id']
        self.assertEqual(self.sql('SELECT total_cents FROM corporate_documents WHERE id=?',(did,))[0][0],21400)
        self.assertEqual(self.request('/api/corporate_documents.php?document_id='+str(did),user=1)[0],404)
        self.assertEqual(self.corporate_post({'action':'issue','id':did,'expected_version':1})[0],409)
        status,result=self.corporate_post({'action':'issue','id':did,'expected_version':1,'reviewed':True});self.assertEqual(status,200,result)
        html=self.request('/api/corporate_documents.php?document_id='+str(did)+'&format=html',user=1);self.assertEqual(html[0],200,html[1]);self.assertIn('&lt;script&gt;',html[1]);self.assertNotIn('<script>alert(1)</script>',html[1])
        self.assertEqual(self.corporate_post(self.corporate_body(id=did,expected_version=2))[0],409)
        self.assertEqual(self.corporate_post({'action':'accept','id':did,'expected_version':2,'reviewed':True},user=1)[0],200)
        status,result=self.corporate_post({'action':'invoice','id':did,'expected_version':3});self.assertEqual(status,200,result);invoice=result['data']['document_id']
        self.assertNotEqual(invoice,did);self.assertEqual(self.sql('SELECT total_cents,state FROM corporate_documents WHERE id=?',(invoice,)),[(21400,'draft')])
        self.assertEqual(self.sql('SELECT id,stock_quantity FROM products ORDER BY id'),before)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM orders')[0][0],0)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM notifications WHERE audience='customer' AND title='Corporate document ready'")[0][0],1)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM notifications WHERE audience='staff' AND title='Corporate quote request'")[0][0],2)

    def test_corporate_permissions_validation_and_immutable_operation_keys(self):
        self.corporate_fixture()
        for actor in [4,6]:self.assertEqual(self.request('/api/corporate_documents.php',user=actor)[0],403)
        self.assertEqual(self.corporate_post(self.corporate_body(),user=5)[0],403)
        self.assertEqual(self.corporate_post(self.corporate_body(),user=1)[0],409)
        for change in [{'lines':[{'description':'Bad','quantity':'1','unit_price':'-1'}]},{'lines':[{'description':'Bad','quantity':'0','unit_price':'1.00'}]},{'discount':'201.00'},{'valid_until':'2020-01-01'},{'email':'bad-address'}]:self.assertEqual(self.corporate_post(self.corporate_body(**change))[0],409)
        key=uuid.uuid4().hex;body=self.corporate_body(operation_key=key)
        status,result=self.tool_post('corporate_documents.php',body);self.assertEqual(status,200,result)
        self.assertEqual(self.tool_post('corporate_documents.php',body)[1],result)
        self.assertEqual(self.tool_post('corporate_documents.php',{**body,'institution':'Changed customer'})[0],409)
        self.assertEqual(self.sql('SELECT COUNT(*) FROM corporate_documents')[0][0],1)

    def test_staff_shoppers_appear_in_customer_directory_without_staff_access_controls(self):
        self.sql("INSERT INTO orders(user_id,total_amount,status,payment_method) VALUES(2,38.54,'delivered','simulation'),(3,25,'processing','cash')")
        status,text,_=self.request('/api/admin_customers.php',user=3);self.assertEqual(status,200,text)
        rows={r['id']:r for r in json.loads(text)['data']};self.assertEqual(set(rows),{1,2,3});self.assertEqual(float(rows[2]['paid_order_value']),0);self.assertEqual(float(rows[3]['paid_order_value']),25)
        self.sql("INSERT INTO account_access_audit(target_id,actor_id,action,reason) VALUES(2,2,'staff-private','Private staff decision')")
        status,text,_=self.request('/api/admin_customers.php?id=2',user=3);self.assertEqual(status,200,text);self.assertEqual(json.loads(text)['data']['access_history'],[])
        self.assertEqual(self.tool_post('admin_customers.php',self.account_change(id=2),user=3)[0],403)

    def test_corporate_storefront_staff_is_a_customer_not_a_document_administrator(self):
        self.corporate_fixture()
        status,result=self.corporate_post(self.corporate_body(user_id=1));self.assertEqual(status,200,result);did=result['data']['document_id']
        self.assertEqual(self.corporate_post({'action':'issue','id':did,'expected_version':1,'reviewed':True})[0],200)
        self.assertEqual(self.scoped_request('/api/corporate_documents.php?document_id='+str(did),user=2)[0],404)
        self.assertEqual(self.scoped_request('/api/corporate_documents.php','POST',self.corporate_body(operation_key=uuid.uuid4().hex),user=2)[0],409)
        self.assertEqual(self.scoped_request('/api/corporate_documents.php','POST',{'action':'issue','id':did,'expected_version':2,'reviewed':True,'operation_key':uuid.uuid4().hex},user=2)[0],409)
        body={**self.corporate_body(),'action':'request','requirements':'Institution items','operation_key':uuid.uuid4().hex}
        status,text,_=self.scoped_request('/api/corporate_documents.php','POST',body,user=2);self.assertEqual(status,200,text)
        self.assertEqual(self.sql('SELECT user_id FROM corporate_requests'),[(2,)])
        status,result=self.corporate_post(self.corporate_body(user_id=1));self.assertEqual(status,200,result);draft=result['data']['document_id']
        self.assertEqual(self.corporate_post({'action':'void','id':draft,'expected_version':1,'reason':'Incorrect procurement recipient'})[0],200)
        self.assertEqual(self.request('/api/corporate_documents.php?document_id='+str(draft),user=1)[0],404)

    def test_order_invoice_shows_recorded_fee_tax_and_simulation_without_cross_owner_access(self):
        self.finance_fixture();self.sql("UPDATE orders SET total_amount=38.54,payment_method='simulation',status='delivered' WHERE id=10");self.sql('UPDATE order_items SET quantity=2,price_at_purchase=4.27 WHERE order_id=10');self.sql('INSERT INTO order_pricing_breakdowns(order_id,item_cents,discount_cents,tax_cents,shipping_cents) VALUES(10,854,0,0,3000)')
        status,html,_=self.request('/api/invoice.php?order_id=10',user=1);self.assertEqual(status,200,html);self.assertIn('TEST DOCUMENT',html);self.assertIn('GHS 30.00',html);self.assertIn('GHS 38.54',html);self.assertIn('GHS 8.54',html)
        self.sql('UPDATE orders SET user_id=3 WHERE id=10');self.assertEqual(self.request('/api/invoice.php?order_id=10',user=1)[0],404)

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--php', required=True)
    parser.add_argument('--mysql-client', help='Path to mysql client for an isolated loopback test server')
    parser.add_argument('--mysql-port', type=int, default=33317)
    ARGS = parser.parse_args()
    unittest.main(argv=['regression.py'], verbosity=2)
