<?php
require_once dirname(__DIR__).'/app/http.php';requireCli();
if(!in_array('--apply',$argv,true)){fwrite(STDERR,"Use --apply\n");exit(1);}
require_once dirname(__DIR__).'/app/db.php';
$pdo->exec('CREATE TABLE IF NOT EXISTS product_review_images (id CHAR(32) PRIMARY KEY,review_id INT NOT NULL,filename VARCHAR(40) NOT NULL,position TINYINT NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_review_images(review_id,position)) ENGINE=InnoDB');
echo "Review picture storage ready.\n";
