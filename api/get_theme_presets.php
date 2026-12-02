<?php
header('Content-Type: application/json');
http_response_code(410);
echo json_encode(['success'=>false,'message'=>'The store uses one versioned brand theme.']);
