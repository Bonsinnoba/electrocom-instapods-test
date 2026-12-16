
import React, { useEffect, useState } from 'react';
import { Bell, Clock, Trash2, Check, CheckCircle, ShieldCheck } from 'lucide-react';
import { useSettings } from '../hooks/useSettings';
import { useNotifications } from '../hooks/useNotifications';
import { useConfirm } from '../hooks/useConfirm';
import { StorePageHeader, StoreEmptyState } from '../components/StorePage';
import { useUser } from '../hooks/useUser';
import { formatRelativeTime } from '../utils/dateFormatter';
import ShortageChoices from '../components/ShortageChoices';
import { fetchMissingItemConfirmations, submitMissingItemConfirmation } from '../services/api';
import NotificationIcon from '../components/NotificationIcon';

export default function Notifications({ searchQuery }) {
  const { siteSettings } = useSettings();
  const siteName = siteSettings.siteName || 'your store';
  const { notifications, markAsRead, markAllAsRead, deleteNotification, clearAllNotifications } = useNotifications();
  const { confirm } = useConfirm();
  const { user } = useUser();
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [filter, setFilter] = useState('all');
  const [pendingConfirmations, setPendingConfirmations] = useState([]);
  const [confirmingId, setConfirmingId] = useState(null);

  useEffect(() => {
    const loadPendingConfirmations = async () => {
      if (!user) return;
      const res = await fetchMissingItemConfirmations();
      if (res.success) {
        setPendingConfirmations(Array.isArray(res.data) ? res.data : []);
      }
    };
    loadPendingConfirmations();
  }, [user]);

  const handleDecision = async (item, choice) => {
    const labels = {
      replace_item: 'replace this item',
      refund_item: 'refund this missing item',
      cancel_order: 'cancel the whole order',
      accept_available: 'continue with available quantity',
    };
    if (!(await confirm(`Confirm that you want to ${labels[choice]} for ORD-${item.order_id}?`))) return;
    setConfirmingId(item.id);
    const res = await submitMissingItemConfirmation(item.id, choice);
    if (res.success) {
      setPendingConfirmations((prev) => prev.filter((x) => x.id !== item.id));
    }
    setConfirmingId(null);
  };

  const filters = [
    { id: 'all', label: 'All', icon: <Bell size={14} /> },
    { id: 'info', label: 'Updates', icon: <Bell size={14} /> },
    { id: 'success', label: 'Success', icon: <CheckCircle size={14} /> },
    { id: 'error', label: 'Alerts', icon: <ShieldCheck size={14} /> },
  ];

  const filteredNotifications = notifications.filter(n => {
    const matchesSearch = !searchQuery || n.text.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesFilter = filter === 'all' || n.type === filter;
    return matchesSearch && matchesFilter;
  });

  const unreadNotifs = filteredNotifications.filter(n => !n.read);
  const readNotifs = filteredNotifications.filter(n => n.read);

  const NotificationCard = ({ notif }) => (
    <article className={`notif-card ${notif.read ? 'is-read' : 'is-unread'}`}>
      <NotificationIcon type={notif.type} size={17} />
      <div className="notif-card-copy">
        <div className="notif-card-heading">
          <strong>{notif.title || 'Store update'}</strong>
          <span className="notif-card-time"><Clock size={12} /> {formatRelativeTime(notif.time)}</span>
        </div>
        <p>{notif.text}</p>
        {!notif.read && <span className="notif-card-new">New</span>}
      </div>
      <div className="notif-card-actions">
        {!notif.read && <button type="button" className="btn-icon" aria-label="Mark as read" title="Mark as read" onClick={() => markAsRead(notif.id)}><Check size={15} /></button>}
        <button type="button" className="btn-icon" aria-label="Delete notification" title="Delete" onClick={() => deleteNotification(notif.id)}><Trash2 size={15} /></button>
      </div>
    </article>
  );

  return (
    <div className="notifications-page store-account-page store-notifications-page">
      <StorePageHeader title="Notifications" eyebrow="Your account" description={`Order updates and messages from ${siteName}.`}>
        <div className="notification-page-actions">
          <button 
            className="btn-secondary" 
            onClick={markAllAsRead}
            disabled={notifications.length === 0}
            style={{ 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center',
              gap: '8px',
              padding: '9px 14px',
              borderRadius: '10px',
              fontWeight: 700,
              background: 'var(--info-bg)',
              color: 'var(--primary-blue)',
              border: '1px solid var(--border-light)',
              cursor: notifications.length === 0 ? 'not-allowed' : 'pointer',
              opacity: notifications.length === 0 ? 0.5 : 1,
              flex: '0 0 auto',
              whiteSpace: 'nowrap'
            }}
          >
            <CheckCircle size={18} /> Mark all read
          </button>
          <button 
            className="btn-secondary" 
            onClick={async () => {
              if (await confirm('Are you sure you want to delete all notifications?')) {
                clearAllNotifications();
              }
            }}
            disabled={notifications.length === 0}
            style={{ 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center',
              gap: '8px',
              padding: '9px 14px',
              borderRadius: '10px',
              fontWeight: 700,
              background: 'var(--danger-bg)',
              color: 'var(--danger)',
              border: '1px solid var(--glass-border)',
              cursor: notifications.length === 0 ? 'not-allowed' : 'pointer',
              opacity: notifications.length === 0 ? 0.5 : 1,
              flex: '0 0 auto',
              whiteSpace: 'nowrap'
            }}
          >
            <Trash2 size={18} /> Clear all
          </button>
        </div>
      </StorePageHeader>

      <div className="store-account-tabs" style={{ display: 'flex', gap: '10px', overflowX: 'auto', paddingBottom: '8px', scrollbarWidth: 'none' }}>
        {filters.map(f => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            aria-pressed={filter === f.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '8px 14px',
              borderRadius: '30px',
              border: '1px solid',
              borderColor: filter === f.id ? 'var(--primary-blue)' : 'var(--border-light)',
              background: filter === f.id ? 'var(--info-bg)' : 'var(--bg-surface)',
              color: filter === f.id ? 'var(--primary-blue)' : 'var(--text-muted)',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.3s ease',
              whiteSpace: 'nowrap'
            }}
          >
            {f.icon}
            {f.label}
          </button>
        ))}
      </div>

      {user && <ShortageChoices key={user.id} onCount={setVerifiedCount} />}
      {!verifiedCount && !filteredNotifications.length && !pendingConfirmations.length && <StoreEmptyState icon={<Bell size={26} />} title="You’re all caught up" description="Order updates and store messages will appear here. Try another filter if you’re looking for something specific." />}
      <div className="notifications-sections">
        {pendingConfirmations.length > 0 && (
          <div className="notif-section">
            <div className="notification-section-heading">
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--warning)', boxShadow: '0 0 10px rgba(245, 158, 11, 0.5)' }}></div>
              <h2 style={{ fontSize: '18px', fontWeight: 800, margin: 0 }}>Action Required</h2>
              <span style={{ padding: '2px 8px', background: 'var(--warning)', color: '#111', borderRadius: '8px', fontSize: '11px', fontWeight: 800 }}>
                {pendingConfirmations.length} PENDING
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px' }}>
              {pendingConfirmations.map((item) => (
                <div key={item.id} className="notif-card glass" style={{ padding: '20px', borderLeft: '4px solid var(--warning)' }}>
                  <div style={{ fontWeight: 800, marginBottom: '8px' }}>Order ORD-{item.order_id}: Item availability issue</div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '14px', marginBottom: '10px' }}>
                    {item.product_name} (Qty: {item.qty_missing}) is unavailable. Choose how you want us to proceed.
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {(item.proposed_options || []).map(choice => <button key={choice} className="btn-secondary" disabled={confirmingId===item.id} onClick={()=>handleDecision(item,choice)}>{({refund_item:'Request refund',accept_available:'Continue with available quantity',cancel_order:'Cancel order'})[choice] || 'Contact support'}</button>)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* New Notifications */}
        {unreadNotifs.length > 0 && (
          <div className="notif-section">
            <div className="notification-section-heading">
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--primary-blue)', boxShadow: '0 0 10px rgba(59, 130, 246, 0.5)' }}></div>
              <h2 style={{ fontSize: '18px', fontWeight: 800, margin: 0 }}>Recent Alerts</h2>
              <span style={{ padding: '2px 8px', background: 'var(--primary-blue)', color: 'white', borderRadius: '8px', fontSize: '11px', fontWeight: 800 }}>{unreadNotifs.length} NEW</span>
            </div>
            <div className="notif-grid" style={{ 
              display: 'grid', 
              gridTemplateColumns: '1fr', 
              gap: '16px' 
            }}>
              {unreadNotifs.map(notif => <NotificationCard key={notif.id} notif={notif} />)}
            </div>
          </div>
        )}

        {/* Earlier Notifications */}
        {readNotifs.length > 0 && <div className="notif-section">
          <div className="notification-section-heading">
            <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--text-muted)', opacity: 0.5 }}></div>
            <h2 style={{ fontSize: '18px', fontWeight: 800, margin: 0 }}>Earlier History</h2>
          </div>
          <div className="notif-grid" style={{ 
            display: 'grid', 
            gridTemplateColumns: '1fr', 
            gap: '16px' 
          }}>
            {readNotifs.map(notif => <NotificationCard key={notif.id} notif={notif} />)}
          </div>
        </div>}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        @media (min-width: 1024px) {
          .notif-grid {
            grid-template-columns: repeat(2, 1fr) !important;
          }
        }
        .notif-card:hover {
          transform: translateY(-2px);
          border-color: var(--primary-blue) !important;
          box-shadow: 0 12px 30px rgba(0,0,0,0.1);
        }
        .btn-icon:hover {
          background: var(--border-light) !important;
          color: var(--primary-blue) !important;
          transform: scale(1.1);
        }
      `}} />
    </div>
  );
}
