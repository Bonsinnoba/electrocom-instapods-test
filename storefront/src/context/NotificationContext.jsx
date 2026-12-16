import { NotificationContext } from '../hooks/useNotifications';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useUser } from '../hooks/useUser';
import { secureStorage } from '../utils/secureStorage';
import { fetchStorefrontNotifications } from '../services/api';


const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';



export const NotificationProvider = ({ children }) => {
  const { user } = useUser();
  const previewNotifications = new URLSearchParams(window.location.search).get('notificationPreview') === '1';

  const [notificationState, setNotificationState] = useState({ owner: null, items: [] });
  const owner = user?.id ?? null;
  const currentOwner = useRef(owner);
  const generation = useRef(0);
  useEffect(() => { currentOwner.current = owner; generation.current++; }, [owner]);
  const notifications = useMemo(() => notificationState.owner === owner ? notificationState.items : [], [notificationState, owner]);
  const setNotifications = useCallback(update => {
    setNotificationState(previous => ({
      owner,
      items: typeof update === 'function' ? update(previous.owner === owner ? previous.items : []) : update,
    }));
  }, [owner]);
  const [toasts, setToasts] = useState([]);
  const pollingIntervalRef = useRef(null);
  const isPollingActiveRef = useRef(false);

  const removeToast = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const addToast = useCallback((text, type = 'info') => {
    const id = Date.now();
    const newToast = { id, text, type };
    setToasts(prev => [...prev, newToast]);
    setTimeout(() => {
      removeToast(id);
    }, 3000);
  }, [removeToast]);

  const stopPolling = useCallback(() => {
    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
      pollingIntervalRef.current = null;
    }
    isPollingActiveRef.current = false;
    generation.current++;
  }, []);

  const fetchServerNotifications = useCallback(async () => {
    if (!user) {
      stopPolling();
      return;
    }
    if (!isPollingActiveRef.current) return;

    const run=++generation.current; const expectedOwner=owner;
    try {
      const response = await fetchStorefrontNotifications();

      if(run!==generation.current || currentOwner.current!==expectedOwner)return;
      // A session refresh may be in flight; try again on the next bounded poll.
      if ([401,403,423].includes(response.status)) {
        setNotifications([]);
        return;
      }

      const result = await response.json();
      if(run!==generation.current || currentOwner.current!==expectedOwner)return;
      if (result.success) {
        // Map server notifications to local format
        const mapped = result.data.map(n => ({
          id: n.id,
          text: n.message,
          title: n.title,
          time: n.created_at,
          read: Boolean(parseInt(n.is_read)),
          type: n.type
        }));
        setNotifications(mapped);
      }
    } catch (error) {
      console.error("Failed to fetch notifications", error);
      // Keep the bounded 30-second subscription alive after transient outages.
    }
  }, [user, owner, stopPolling, setNotifications]);

  useEffect(() => {
    if (user) {
      if (previewNotifications) {
        const now = Date.now();
        setNotifications([
          { id: now + 1, title: 'Order update', text: 'Order #2048 is ready for pickup at the Wa location.', time: new Date(now - 4 * 60_000).toISOString(), read: false, type: 'order' },
          { id: now + 2, title: 'Payment confirmed', text: 'Your payment for order #2046 has been confirmed.', time: new Date(now - 58 * 60_000).toISOString(), read: false, type: 'order' },
          { id: now + 3, title: 'Weekend offer', text: 'Save 10% on selected components through Sunday.', time: new Date(now - 5 * 60 * 60_000).toISOString(), read: true, type: 'promo' },
          { id: now + 4, title: 'Account security', text: 'Your password was updated successfully.', time: new Date(now - 2 * 86400_000).toISOString(), read: true, type: 'security' },
        ]);
        return () => stopPolling();
      }
      isPollingActiveRef.current = true;
      // Fetch completion updates state asynchronously; polling is a subscription.
      Promise.resolve().then(fetchServerNotifications);
      pollingIntervalRef.current = setInterval(fetchServerNotifications, 30000); // 30s poll
    } else {
      stopPolling();
    }
    return () => {
      stopPolling();
    };
  }, [user, fetchServerNotifications, stopPolling, previewNotifications, setNotifications]);

  useEffect(() => {
    const refresh = () => {
      if (!previewNotifications && document.visibilityState === 'visible' && user) fetchServerNotifications();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [user, fetchServerNotifications, previewNotifications]);

  // Immediately stop polling on global auth_unauthorized event
  useEffect(() => {
    const handleUnauthorized = () => {
      stopPolling();
      setNotifications([]);
    };
    window.addEventListener('auth_unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('auth_unauthorized', handleUnauthorized);
    };
  }, [stopPolling, setNotifications]);

  const addNotification = useCallback((text, type = 'info') => {
    // This adds a temporary local notification, usually for UI actions
    // Real persistent notifications from the server will be fetched next poll
    const newNotif = {
      id: Date.now(),
      text,
      time: new Date().toISOString(),
      read: false,
      type
    };
    setNotifications(prev => [newNotif, ...prev]);
  }, [setNotifications]);

  const markAsRead = useCallback(async (id) => {
    // Optimistic update
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
    
    // Server update if it's a persistent ID
    if (typeof id === 'number' && id < 1000000000000) { // Simple check for non-timestamp ID
        try {
            const token = secureStorage.getItem('token', 'shared');
            await fetch(`${API_BASE_URL}/get_notifications.php?action=mark_read`, {
                method: 'POST',
                credentials: 'include',
                headers: {
                  'Content-Type': 'application/json',
                  'X-App-ID': 'storefront',
                  ...(token ? { 'X-Session-Token': token } : {})
                },
                body: JSON.stringify({ id })
            });
        } catch (error) {
            console.error("Failed to mark notification as read on server", error);
        }
    }
  }, [setNotifications]);

  const markAllAsRead = useCallback(() => {
    notifications.filter(notification => !notification.read).forEach(notification => markAsRead(notification.id));
  }, [notifications, markAsRead]);

  const deleteNotification = useCallback((id) => {
    setNotifications(prev => prev.filter(n => n.id !== id));

    if (typeof id === 'number' && id < 1000000000000) {
      const token = secureStorage.getItem('token', 'shared');
      fetch(`${API_BASE_URL}/get_notifications.php?action=delete`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-App-ID': 'storefront',
          ...(token ? { 'X-Session-Token': token } : {})
        },
        body: JSON.stringify({ id })
      }).catch((error) => {
        console.error("Failed to delete notification on server", error);
      });
    }
  }, [setNotifications]);

  const clearAllNotifications = useCallback(() => {
    setNotifications([]);
  }, [setNotifications]);

  const visibleNotifications = user ? notifications : [];
  const unreadCount = visibleNotifications.filter(n => !n.read).length;

  return (
    <NotificationContext.Provider value={{ 
      notifications: visibleNotifications,
      unreadCount, 
      addNotification, 
      markAsRead, 
      markAllAsRead, 
      deleteNotification, 
      clearAllNotifications,
      toasts,
      addToast,
      removeToast
    }}>
      {children}
    </NotificationContext.Provider>
  );
};
