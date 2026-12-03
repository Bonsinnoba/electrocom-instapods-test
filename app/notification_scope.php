<?php
/** The calling interface narrows access; a header alone never grants staff rights. */
function notificationScope(PDO $pdo,int $actor): array {
    $app=$_SERVER['HTTP_X_APP_ID']??'storefront';
    if(!in_array($app,['storefront','admin'],true))sendResponse(false,'Invalid notification interface.',null,400);
    if(($app!=='admin') && in_array($_GET['admin']??'', ['true','1'],true))sendResponse(false,'Staff notifications require a staff session.',null,403);
    if($app==='admin'){
        $role=getUserRole($actor,$pdo);
        if(($GLOBALS['authenticated_app']??null)!=='admin'||!in_array($role,RBAC_ALL_ADMINS,true))sendResponse(false,'Staff notifications require a staff session.',null,403);
        return ['staff',$role];
    }
    return ['customer',null];
}
function notificationPredicate(array $scope): array {
    return $scope[0]==='staff' ? ['audience=? AND recipient_role=?',$scope] : ["audience=? AND recipient_role IS NULL",['customer']];
}
