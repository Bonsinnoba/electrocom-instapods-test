#!/usr/bin/env python3
"""Run on the deployment host. Restore only into a newly created disposable database.
No credentials or customer rows are printed. The application database is never restored over.
"""
import gzip, hashlib, json, re, subprocess, uuid
from datetime import datetime, timezone
from pathlib import Path
ROOT=Path('/opt/electrocom')
if not (ROOT/'deploy/staging/compose.yaml').is_file(): raise SystemExit('Run on the deployment host')
COMPOSE=['sudo','docker','compose','-f',str(ROOT/'deploy/staging/compose.yaml')]
def command(args,data=None):
    return subprocess.run(args,input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,cwd=ROOT).stdout
MYSQL=COMPOSE+['exec','-T','db','sh','-c','MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot --batch --raw --skip-column-names']
def sql(query):return command(MYSQL,query.encode()).decode().strip()
name='electrocom_restore_qa_'+uuid.uuid4().hex[:12]
assert re.fullmatch(r'electrocom_restore_qa_[a-f0-9]{12}',name)
created=False
try:
    files=command(COMPOSE+['exec','-T','app','sh','-c','ls -1 /srv/electrocom/api/backups/snapshot_*.sql.gz']).decode().splitlines()
    path=sorted(files)[-1]
    if not re.fullmatch(r'/srv/electrocom/api/backups/snapshot_\d{8}_\d{6}_[a-f0-9]+\.sql\.gz',path):raise RuntimeError('Unexpected snapshot name')
    compressed=command(COMPOSE+['exec','-T','app','cat',path])
    expected=command(COMPOSE+['exec','-T','app','cat',path+'.sha256']).decode().split()[0]
    if not hashlib.sha256(compressed).hexdigest()==expected:raise RuntimeError('Snapshot checksum failed')
    dump=gzip.decompress(compressed)
    if re.search(rb'(?im)^\s*(USE\s|CREATE\s+DATABASE|DROP\s+DATABASE)',dump):raise RuntimeError('Snapshot can switch database; refusing')
    if re.search(rb'`electrocom_staging`\s*\.',dump):raise RuntimeError('Snapshot contains qualified live database references; refusing')
    sql(f'CREATE DATABASE `{name}`');created=True
    command(MYSQL,f'USE `{name}`;\n'.encode()+dump)
    tables=sql(f'SHOW TABLES FROM `{name}`').splitlines()
    live=sql('SHOW TABLES FROM electrocom_staging').splitlines()
    if tables!=live:raise RuntimeError('Restored table inventory differs')
    compared=0
    append_only_drift={}
    for table in tables:
        if not re.fullmatch(r'[a-zA-Z0-9_]+',table):raise RuntimeError('Unsafe table name')
        counts=sql(f'SELECT (SELECT COUNT(*) FROM `{name}`.`{table}`),(SELECT COUNT(*) FROM `electrocom_staging`.`{table}`)').split('\t')
        if counts[0]!=counts[1]:
            if table in {'traffic_logs','system_logs','admin_pin_audit'} and int(counts[1])>=int(counts[0]):append_only_drift[table]=int(counts[1])-int(counts[0])
            else:raise RuntimeError('Business rows changed since snapshot or restored count differs: '+table)
        compared+=1
    result={'checked_at':datetime.now(timezone.utc).isoformat(),'status':'passed','snapshot':Path(path).name,'checksum_verified':True,'gzip_verified':True,'tables_compared':compared,'all_business_row_counts_match':True,'live_append_only_drift':append_only_drift,'disposable_database_removed':False}
finally:
    if created:sql(f'DROP DATABASE `{name}`')
result['disposable_database_removed']=True
report=ROOT/'deploy/staging/last_restore_drill.json'
report.write_text(json.dumps(result,indent=2)+'\n');report.chmod(0o600)
print(json.dumps(result,indent=2))
