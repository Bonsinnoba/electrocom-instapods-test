<?php
require_once __DIR__ . '/../app/customer_order_timeline.php';

function timelineAssert(bool $ok, string $label): void {
    if (!$ok) throw new RuntimeException($label);
    echo "PASS $label\n";
}

$order = ['id'=>17, 'status'=>'processing', 'delivery_method'=>'pickup', 'created_at'=>'2026-12-04 10:00:00'];
$events = [];
foreach (['confirmed','picking','inspection','packaging','packed','shipped','delivered'] as $key) {
    $events[] = ['status_key'=>$key, 'created_at'=>'2026-12-04 10:00:00'];
}
foreach (['queued'=>'confirmed','picking'=>'picking','inspection'=>'inspection','packaging'=>'packaging','ready'=>'packed'] as $stage=>$current) {
    $timeline = customerOrderTimelineFromState($order, ['stage'=>$stage,'inspection_round'=>0,'updated_at'=>'2026-12-04 10:01:00'], array_values(array_filter($events,fn($e)=>$e['status_key']!=='picking' || $stage!=='queued')));
    timelineAssert($timeline['current']===$current, "$stage maps to the customer stage");
    timelineAssert(count($timeline['steps'])===7, "$stage exposes all seven steps");
}
$pickup = customerOrderTimelineFromState(array_merge($order,['status'=>'shipped']),null,$events);
timelineAssert($pickup['current']==='shipped' && $pickup['steps'][5]['label']==='Ready for pickup', 'release means ready for collection, not collected');
$delivery = customerOrderTimelineFromState(array_merge($order,['status'=>'shipped','delivery_method'=>'delivery']),null,$events);
timelineAssert($delivery['steps'][5]['label']==='On its way', 'delivery uses dispatch wording');
$done = customerOrderTimelineFromState(array_merge($order,['status'=>'delivered']),null,$events);
timelineAssert($done['current']==='delivered' && $done['steps'][6]['label']==='Collected', 'verified pickup completes collection');
$hold = customerOrderTimelineFromState($order,['stage'=>'stock_hold','inspection_round'=>1],$events);
timelineAssert($hold['stock_exception']===true && str_contains($hold['message'],'availability'), 'stock holds remain visible');
$pending = customerOrderTimelineFromState(array_merge($order,['status'=>'pending']),null,[]);
timelineAssert($pending['current']==='pending' && !array_filter($pending['steps'],fn($s)=>$s['state']!=='upcoming'), 'unpaid orders do not fabricate completion');
$cancelled = customerOrderTimelineFromState(array_merge($order,['status'=>'cancelled']),null,[]);
timelineAssert($cancelled['current']==='cancelled', 'cancelled orders stay cancelled');
