<?php
function classifyLegacyNotifications(PDO $pdo): array {
    $staffTitles=['New Order Received','Low Stock Alert','Security Alert: Account Locked','Return request received','Refund Needed: Missing-Item Confirmation Expired','Anomaly: Restocked Archived Items','⚠ Refund Failed – Action Required','⚠ Webhook DLQ Alert – Action Required'];
    $marks=implode(',',array_fill(0,count($staffTitles),'?'));
    $q=$pdo->prepare("UPDATE notifications SET audience='staff',recipient_role=(SELECT role FROM users WHERE users.id=notifications.user_id) WHERE audience='unclassified' AND user_id IN (SELECT id FROM users WHERE role IN ('super','store_manager')) AND (title IN ($marks) OR title LIKE 'Low Stock Alert:%')");$q->execute($staffTitles);
    $q=$pdo->prepare("UPDATE notifications SET audience='staff',recipient_role='super' WHERE audience='unclassified' AND title IN ('Operations need attention','SMS queue failures','Low disk space','Large log volume')");$q->execute();
    $pdo->exec("UPDATE notifications SET audience='staff',recipient_role='picker' WHERE audience='unclassified' AND title='Picking assignment'");
    $titles=['Order Placed Successfully','Order action required','Return request update','Order Update','Preparing your order','Quality check','Packed and ready','Ready for pickup','Order dispatched'];
    $marks=implode(',',array_fill(0,count($titles),'?'));$q=$pdo->prepare("UPDATE notifications SET audience='customer',recipient_role=NULL WHERE audience='unclassified' AND title IN ($marks) AND type IN ('order','info')");$q->execute($titles);
    $pdo->exec("UPDATE notifications SET audience='customer',recipient_role=NULL WHERE audience='unclassified' AND type='promo' AND user_id IN (SELECT id FROM users WHERE role='customer')");
    $pdo->exec("UPDATE notifications SET audience='customer',recipient_role=NULL WHERE audience='unclassified' AND type='info' AND title LIKE 'Welcome to %!' AND message='We are excited to have you here. Start exploring our catalog!'");
    return $pdo->query('SELECT audience,COUNT(*) AS total FROM notifications GROUP BY audience')->fetchAll(PDO::FETCH_ASSOC);
}
