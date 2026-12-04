CREATE TABLE IF NOT EXISTS corporate_requests (
 id INT AUTO_INCREMENT PRIMARY KEY,user_id INT NOT NULL,status VARCHAR(24) NOT NULL DEFAULT 'requested',body_json MEDIUMTEXT NOT NULL,
 created_at DATETIME NOT NULL,updated_at DATETIME NOT NULL,INDEX corporate_request_owner(user_id,id)
);
CREATE TABLE IF NOT EXISTS corporate_documents (
 id INT AUTO_INCREMENT PRIMARY KEY,request_id INT NULL,user_id INT NULL,kind VARCHAR(16) NOT NULL,state VARCHAR(16) NOT NULL DEFAULT 'draft',
 document_number VARCHAR(40) NULL UNIQUE,source_document_id INT NULL UNIQUE,body_json MEDIUMTEXT NOT NULL,total_cents INT NOT NULL DEFAULT 0,
 version INT NOT NULL DEFAULT 1,created_by INT NOT NULL,issued_by INT NULL,created_at DATETIME NOT NULL,issued_at DATETIME NULL,responded_at DATETIME NULL,
 INDEX corporate_document_owner(user_id,id),INDEX corporate_document_request(request_id,id)
);
CREATE TABLE IF NOT EXISTS corporate_document_events (
 id INT AUTO_INCREMENT PRIMARY KEY,document_id INT NULL,request_id INT NULL,actor_id INT NOT NULL,action VARCHAR(32) NOT NULL,reason TEXT NULL,created_at DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS corporate_operations (
 operation_key VARCHAR(64) PRIMARY KEY,actor_id INT NOT NULL,request_hash CHAR(64) NOT NULL,result_json TEXT NULL,created_at DATETIME NOT NULL
);
