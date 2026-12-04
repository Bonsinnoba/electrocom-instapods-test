import HandoverCode from '../components/HandoverCode';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, Truck, CheckCircle, Clock, ExternalLink, Calendar, Hash, MapPin, Loader, FileText, RotateCcw, X, XCircle } from 'lucide-react';
import { formatDateTime } from '../utils/dateFormatter';
import { useUser } from '../hooks/useUser';
import { fetchOrders, fetchReturnItems, downloadInvoice, requestReturn, fetchMyReturns, cancelOrder } from '../services/api';
import { useSettings } from '../hooks/useSettings';
import OrderTimeline from '../components/OrderTimeline';
import OrderTrackingModal from '../components/OrderTrackingModal';
import { StorePageHeader, StoreEmptyState } from '../components/StorePage';
import { useNotifications } from '../hooks/useNotifications';

export default function Orders() {
  const { user } = useUser();
  const { formatPrice } = useSettings();
  const { addToast } = useNotifications();
  const [orders, setOrders] = useState([]);
  const [view, setView] = useState('all');
  const [loading, setLoading] = useState(true);
  const [trackingOrderId, setTrackingOrderId] = useState(null);
  const [isTrackingOpen, setIsTrackingOpen] = useState(false);

  // Return request modal state
  const [returnModalOrder, setReturnModalOrder] = useState(null);
  const [selectedReturnItems, setSelectedReturnItems] = useState({});
  const [returnReason, setReturnReason] = useState('');
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false);

  // Return status per order (order_id -> array of return records)
  const [returnsByOrder, setReturnsByOrder] = useState({});

  // Cancel order modal state
  const [cancelModalOrder, setCancelModalOrder] = useState(null);
  const [isCancelling, setIsCancelling] = useState(false);

  const openTracking = (id) => {
    setTrackingOrderId(id);
    setIsTrackingOpen(true);
  };

  const openReturnModal = async (order) => {
    try {
      const detail = await fetchReturnItems(order.id);
      if (!detail.eligible) throw new Error('This order is outside its return window. Contact support for help.');
      setReturnModalOrder({ ...order, ...detail });
      setSelectedReturnItems({}); setReturnReason('');
    } catch (error) { addToast(error.message, 'error'); }
  };

  const closeReturnModal = () => {
    setReturnModalOrder(null);
    setSelectedReturnItems({});
    setReturnReason('');
  };

  const openCancelModal = (order) => {
    setCancelModalOrder(order);
  };

  const closeCancelModal = () => {
    setCancelModalOrder(null);
  };

  const loadReturnsForOrder = async (orderId) => {
    try {
      const res = await fetchMyReturns(orderId);
      if (res.success) {
        setReturnsByOrder(prev => ({ ...prev, [orderId]: res.data }));
      }
    } catch {
      // Non-critical — return status is supplementary info, fail silently
    }
  };

  const handleCancelOrder = async () => {
    if (!cancelModalOrder) return;

    setIsCancelling(true);
    try {
      const data = await cancelOrder(cancelModalOrder.id);

      if (data.success) {
        addToast('Order cancelled successfully', 'success');
        closeCancelModal();
        // Reload orders
        const ordersData = await fetchOrders(user.id);
        setOrders(ordersData);
      } else {
        addToast(data.message || 'Failed to cancel order', 'error');
      }
    } catch {
      addToast('An error occurred while cancelling the order', 'error');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleSubmitReturn = async () => {
    if (!returnModalOrder) return;
    
    const itemsPayload = Object.keys(selectedReturnItems).map(pid => ({
      ...(pid.startsWith('line:') ? { order_item_id: Number(pid.slice(5)) } : { product_id: Number(pid.replace('product:', '')) }),
      quantity: selectedReturnItems[pid]
    })).filter(i => i.quantity > 0);

    if (itemsPayload.length === 0) {
      addToast('Please select at least one item to return.', 'error');
      return;
    }

    setIsSubmittingReturn(true);
    try {
      const res = await requestReturn(returnModalOrder.id, itemsPayload, returnReason);
      if (res.success) {
        addToast('Return request submitted! Awaiting admin approval.', 'success');
        loadReturnsForOrder(returnModalOrder.id);
        closeReturnModal();
      } else {
        addToast(res.error || res.message || 'Failed to submit return request.', 'error');
      }
    } catch {
      addToast('An error occurred while submitting your return request.', 'error');
    } finally {
      setIsSubmittingReturn(false);
    }
  };

  useEffect(() => {
    let alive = true;
    setOrders([]); setReturnsByOrder({}); setLoading(true);
    const loadOrders = async () => {
      if (!user) {
          setLoading(false);
          return;
      }
      try {
        const data = await fetchOrders(user.id);
        if (!alive) return;
        setOrders(data);

        // Load return statuses for all orders in one call, grouped client-side
        const returnsRes = await fetchMyReturns();
        if (returnsRes.success && Array.isArray(returnsRes.data)) {
          const grouped = {};
          returnsRes.data.forEach(r => {
            if (!grouped[r.order_id]) grouped[r.order_id] = [];
            grouped[r.order_id].push(r);
          });
          if (alive) setReturnsByOrder(grouped);
        }
      } catch {
        console.error("Failed to load orders");
      } finally {
        if (alive) setLoading(false);
      }
    };
    loadOrders();
    const timer=setInterval(()=>{if(document.visibilityState==='visible')loadOrders();},30000);
    return ()=>{alive=false;clearInterval(timer);};
  }, [user]);

  const activeOrders = orders.filter(o => ['pending','processing','shipped'].includes(o.status));
  const completeOrders = orders.filter(o => ['completed','delivered'].includes(o.status));
  const cancelledOrders = orders.filter(o => o.status === 'cancelled');
  const visibleOrders = view === 'active' ? activeOrders : view === 'completed' ? completeOrders : view === 'cancelled' ? cancelledOrders : orders;
  const labelFor = order => order.status === 'cancelled' ? 'Cancelled' : order.progress?.steps?.find(s=>s.state==='current')?.label || (order.status==='pending'?'Awaiting payment':order.status==='shipped'?(order.delivery_method==='pickup'?'Ready for pickup':'On its way'):['delivered','completed'].includes(order.status)?(order.delivery_method==='pickup'?'Collected':'Delivered'):'Confirmed');
  const OrderCard = ({order}) => <article className="purchase-row">
    <header className="purchase-row-head"><div><span className="purchase-number">Order #{order.id}</span><small>{formatDateTime(order.created_at, {dateStyle:'medium',timeStyle:'short'})}</small></div><span className={'purchase-status status-'+order.status}>{labelFor(order)}</span></header>
    <div className="purchase-row-main"><div className="purchase-products"><Package size={23}/><div><h2>{typeof order.items==='string' && order.items ? order.items : 'Your selected items'}</h2><p>{order.delivery_method==='pickup'?'Collect from your selected pickup point':'Delivery to your selected address'}</p></div></div><div className="purchase-total"><small>Order total</small><strong>{formatPrice(Number(order.total_amount||0))}</strong></div></div>
    {Number(order.refunded_amount)>0 && <p className="purchase-refund">Refunded: {formatPrice(Number(order.refunded_amount))}</p>}
    {Boolean(Number(order.has_pending_refund)) && <p className="purchase-refund">Refund awaiting processing</p>}
    {(returnsByOrder[order.id]||[]).map(ret=><p className="purchase-return" key={ret.id}>Return {ret.status}: {ret.product_name}{ret.variant_sku?' / '+ret.variant_sku:''} × {ret.quantity}{ret.resolution_note?' - '+ret.resolution_note:''}</p>)}
    <footer className="purchase-actions"><button type="button" className="store-page-primary" onClick={()=>openTracking(order.id)}>View order <ExternalLink size={14}/></button><button type="button" className="store-page-secondary" onClick={()=>downloadInvoice(order.id).catch(error=>addToast(error.message,'error'))}><FileText size={14}/> Invoice</button>{['completed','delivered'].includes(order.status)&&<button className="store-page-secondary" onClick={()=>openReturnModal(order)}><RotateCcw size={14}/> Request return</button>}{order.status==='pending'&&<button className="store-page-secondary" onClick={()=>openCancelModal(order)}>Cancel unpaid order</button>}{order.status==='processing'&&<Link to="/support" className="purchase-support">Need help?</Link>}</footer>
    <details className="purchase-details"><summary>Progress and collection details</summary><OrderTimeline progress={order.progress}/>{order.status==='shipped'&&<HandoverCode orderId={order.id} status={order.status}/>}</details>
  </article>;

  if (loading) return <div style={{ padding: '40px', textAlign: 'center' }}><Loader className="animate-spin" /> Loading orders...</div>;
  if (!user) return <div style={{ padding: '40px', textAlign: 'center' }}>Please log in to view orders.</div>;

  return (
    <div className="orders-page store-account-page store-orders-page">
      <StorePageHeader title="Your orders" eyebrow="Your account" description="Follow your current orders and revisit past purchases." />
      <div className="purchase-overview"><span><strong>{activeOrders.length}</strong> in progress</span><span><strong>{completeOrders.length}</strong> completed</span><Link to="/corporate">Buying for an institution? Request a quote <ExternalLink size={14}/></Link></div>
      <nav className="purchase-tabs" aria-label="Order filters">{[['all','All orders',orders.length],['active','In progress',activeOrders.length],['completed','Completed',completeOrders.length],['cancelled','Cancelled',cancelledOrders.length]].map(([key,label,count])=><button type="button" key={key} aria-pressed={view===key} className={view===key?'is-active':''} onClick={()=>setView(key)}>{label} <span>{count}</span></button>)}</nav>
      <div className="purchase-list">{visibleOrders.map(order=><OrderCard key={order.id} order={order}/>)}{!visibleOrders.length&&<StoreEmptyState icon={<Package size={26}/>} title={orders.length?'No orders in this view':'Your orders will appear here'} description={orders.length?'Choose another filter to see your other orders.':'Follow purchases and download invoices here after placing an order.'} action="Explore the shop" to="/shop"/>}</div>

      <OrderTrackingModal 
        isOpen={isTrackingOpen}
        orderId={trackingOrderId}
        onClose={() => setIsTrackingOpen(false)}
      />

      {/* Return Request Modal */}
      {returnModalOrder && (
        <div role="dialog" aria-modal="true" aria-labelledby="return-request-title" style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            maxWidth: '500px',
            width: '100%',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '24px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 id="return-request-title" style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>Request Return</h2>
              <button
                onClick={closeReturnModal}
                aria-label="Close return request"
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: '8px' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ marginBottom: '20px', padding: '12px', background: 'var(--bg-main)', borderRadius: '8px' }}>
              <div style={{ fontWeight: 700, color: 'var(--primary-blue)' }}>Order #{returnModalOrder.id}</div>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                {formatPrice(parseFloat(returnModalOrder.total_amount || 0))}
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600, fontSize: '14px' }}>
                Select Items to Return
              </label>
              {returnModalOrder.items && Array.isArray(returnModalOrder.items) ? (
                returnModalOrder.items.map((item, idx) => {
                  const pid = item.order_item_id ? `line:${item.order_item_id}` : `product:${item.product_id || item.id}`;
                  const maxQty = Number(item.returnable_qty ?? item.quantity ?? item.qty ?? 1);
                  return (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px', background: 'var(--bg-main)', borderRadius: '8px', marginBottom: '8px' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: '14px' }}>{item.line_label || item.name || item.product_name}</div>
                        {(item.variant_sku || item.selected_color) && <div>{[item.variant_sku, item.selected_color].filter(Boolean).join(' · ')}</div>}
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Max: {maxQty}</div>
                      </div>
                      <input
                        type="number"
                        min="0"
                        aria-label={`Return quantity for ${item.line_label || item.name || item.product_name}`}
                        disabled={maxQty === 0}
                        max={maxQty}
                        value={selectedReturnItems[pid] || 0}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          setSelectedReturnItems(prev => ({
                            ...prev,
                            [pid]: isNaN(val) ? 0 : Math.min(maxQty, Math.max(0, val))
                          }));
                        }}
                        style={{ width: '70px', padding: '8px', borderRadius: '6px', border: '1px solid var(--border-light)', textAlign: 'center' }}
                      />
                    </div>
                  );
                })
              ) : (
                <div style={{ padding: '12px', color: 'var(--text-muted)', fontSize: '13px' }}>
                  No items found for this order.
                </div>
              )}
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600, fontSize: '14px' }}>
                Reason for Return
              </label>
              <textarea
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Please explain why you want to return these items..."
                style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-main)', minHeight: '80px', resize: 'vertical', fontSize: '14px' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={closeReturnModal}
                disabled={isSubmittingReturn}
                style={{ flex: 1, padding: '12px', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-main)', fontWeight: 600, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                onClick={handleSubmitReturn}
                disabled={isSubmittingReturn}
                style={{ flex: 1, padding: '12px', borderRadius: '8px', border: 'none', background: 'var(--primary-blue)', color: 'white', fontWeight: 600, cursor: 'pointer', opacity: isSubmittingReturn ? 0.7 : 1 }}
              >
                {isSubmittingReturn ? 'Submitting...' : 'Submit Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Order Confirmation Modal */}
      {cancelModalOrder && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            maxWidth: '400px',
            width: '100%',
            padding: '24px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>Cancel Order</h2>
              <button
                onClick={closeCancelModal}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: '8px' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ marginBottom: '20px', padding: '12px', background: 'var(--danger-bg)', borderRadius: '8px', border: '1px solid var(--danger)' }}>
              <div style={{ fontWeight: 700, color: 'var(--danger)', marginBottom: '4px' }}>Order #{cancelModalOrder.id}</div>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                {formatPrice(parseFloat(cancelModalOrder.total_amount || 0))}
              </div>
            </div>

            <p style={{ marginBottom: '20px', fontSize: '14px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Cancel this unpaid order? If you have made a payment, contact support first so it can be reviewed.
            </p>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={closeCancelModal}
                disabled={isCancelling}
                style={{ flex: 1, padding: '12px', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-main)', fontWeight: 600, cursor: 'pointer' }}
              >
                Keep Order
              </button>
              <button
                onClick={handleCancelOrder}
                disabled={isCancelling}
                style={{ flex: 1, padding: '12px', borderRadius: '8px', border: 'none', background: 'var(--danger)', color: 'white', fontWeight: 600, cursor: 'pointer', opacity: isCancelling ? 0.7 : 1 }}
              >
                {isCancelling ? 'Cancelling...' : 'Cancel Order'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
