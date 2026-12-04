<?php
require_once __DIR__.'/../app/http.php';requireCli();
if(!in_array('--apply',$argv,true)){fwrite(STDERR,"Use --apply.\n");exit(1);}
require_once __DIR__.'/../app/db.php';
$pdo->exec(file_get_contents(__DIR__.'/shortage_schema.sql'));
echo "Checklist and verified-shortage schema ready.\n";
