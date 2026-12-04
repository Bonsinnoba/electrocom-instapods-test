<?php
require_once __DIR__.'/../app/http.php';requireCli();
if(!in_array('--apply',$argv,true)){fwrite(STDERR,"Use --apply. Existing storefront sessions must sign in again.\n");exit(1);}
require_once __DIR__.'/../app/db.php';
$pdo->exec(file_get_contents(__DIR__.'/storefront_session_schema.sql'));
echo "Storefront session-family schema ready (additive/idempotent).\n";
