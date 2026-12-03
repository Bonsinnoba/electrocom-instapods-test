<?php
require_once dirname(__DIR__).'/app/http.php';requireCli();
if(!in_array('--apply',$argv,true)){fwrite(STDERR,"Use --apply\n");exit(1);}
require_once dirname(__DIR__).'/app/db.php';require_once dirname(__DIR__).'/app/notification_migration.php';
$columns=$pdo->query('SHOW COLUMNS FROM notifications')->fetchAll(PDO::FETCH_COLUMN);
if(!in_array('audience',$columns,true))$pdo->exec("ALTER TABLE notifications ADD COLUMN audience VARCHAR(16) NOT NULL DEFAULT 'unclassified'");
if(!in_array('recipient_role',$columns,true))$pdo->exec('ALTER TABLE notifications ADD COLUMN recipient_role VARCHAR(32) NULL');
$indexes=$pdo->query('SHOW INDEX FROM notifications')->fetchAll(PDO::FETCH_ASSOC);
if(!in_array('idx_notification_inbox',array_column($indexes,'Key_name'),true))$pdo->exec('CREATE INDEX idx_notification_inbox ON notifications(user_id,audience,recipient_role,dismissed_at,id)');
echo json_encode(['audiences'=>classifyLegacyNotifications($pdo),'unclassified'=>'Retained privately; never exposed to either inbox.'],JSON_PRETTY_PRINT)."\n";
