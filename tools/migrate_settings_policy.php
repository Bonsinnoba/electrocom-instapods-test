<?php
/** One-time, reversible data normalization. Legacy records remain archived in the database. */
require_once dirname(__DIR__) . '/app/http.php';
requireCli();
if (!in_array('--apply', $argv, true)) { fwrite(STDERR, "Run with --apply to archive settings and consolidate carousel visibility.\n"); exit(1); }
require_once dirname(__DIR__) . '/app/db.php';
require_once dirname(__DIR__) . '/app/cache.php';
$pdo->exec("CREATE TABLE IF NOT EXISTS settings_policy_archive (migration_key VARCHAR(80) PRIMARY KEY, snapshot_json LONGTEXT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
$pdo->beginTransaction();
try {
    $marker=$pdo->prepare('SELECT migration_key FROM settings_policy_archive WHERE migration_key=? FOR UPDATE');
    $marker->execute(['admin-policy-v1']);
    if ($marker->fetchColumn()) { $pdo->rollBack(); echo "Settings policy migration already applied.\n"; exit; }
    $settings=$pdo->query('SELECT * FROM site_settings')->fetchAll(PDO::FETCH_ASSOC);
    $promotion=$pdo->query('SELECT * FROM flash_sale_banner_settings WHERE id=1 FOR UPDATE')->fetch(PDO::FETCH_ASSOC);
    $contacts=[];
    foreach(['siteEmail'=>'SITE_EMAIL','phone1'=>'PHONE1','phone2'=>'PHONE2','whatsapp'=>'WHATSAPP'] as $key=>$envKey) {
        $value=getenv($envKey); if($value!==false)$contacts[$key]=$value;
    }
    $pdo->prepare('INSERT INTO settings_policy_archive (migration_key,snapshot_json) VALUES (?,?)')->execute(['admin-policy-v1',json_encode(['site_settings'=>$settings,'promotion_settings'=>$promotion,'environment_contacts'=>$contacts],JSON_THROW_ON_ERROR)]);
    // Preserve previously environment-backed contact details once, then let the business editor own them.
    foreach($contacts as $key=>$value) {
        $exists=$pdo->prepare('SELECT setting_key FROM site_settings WHERE setting_key=?');$exists->execute([$key]);
        if($exists->fetchColumn())$pdo->prepare("UPDATE site_settings SET setting_value=?,value_type='string',category='identity',is_public=1 WHERE setting_key=?")->execute([$value,$key]);
        else $pdo->prepare("INSERT INTO site_settings (setting_key,setting_value,value_type,category,is_public) VALUES (?,?,'string','identity',1)")->execute([$key,$value]);
    }
    $globalEnabled=true;
    foreach ($settings as $row) if ($row['setting_key']==='flashSaleBannerEnabled') $globalEnabled=filter_var($row['setting_value'],FILTER_VALIDATE_BOOLEAN);
    if ($promotion) {
        $enabled=$globalEnabled && (bool)$promotion['is_enabled'] && (bool)($promotion['include_promotion_items']??1);
        $pdo->prepare('UPDATE flash_sale_banner_settings SET is_enabled=?, include_promotion_items=1, low_stock_enabled=0, new_arrivals_days=7, promotion_enabled=0 WHERE id=1')->execute([(int)$enabled]);
    }
    $pdo->commit();
    foreach(['db_settings'=>'settings','merged_settings_policy_v1'=>'settings','always_load_settings_policy_v1'=>'settings_always','occasional_settings_policy_v1'=>'settings_occasional','homepage_boot_policy_v1'=>'homepage'] as $key=>$group)eh_cache_delete($key,$group);
    echo "Archived legacy settings and consolidated promotion visibility. No business settings or saved slides deleted.\n";
} catch (Throwable $e) { if($pdo->inTransaction())$pdo->rollBack(); throw $e; }
