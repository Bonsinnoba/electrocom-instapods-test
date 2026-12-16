import React from 'react';
import { Bell, CheckCircle, Megaphone, PackageCheck, ShieldAlert } from 'lucide-react';

const notificationKinds = {
  order: { Icon: PackageCheck, tone: 'order' },
  success: { Icon: CheckCircle, tone: 'success' },
  promo: { Icon: Megaphone, tone: 'promo' },
  security: { Icon: ShieldAlert, tone: 'security' },
  error: { Icon: ShieldAlert, tone: 'security' },
  info: { Icon: Bell, tone: 'info' },
};

export default function NotificationIcon({ type, size = 16 }) {
  const { Icon, tone } = notificationKinds[type] || notificationKinds.info;
  return <span className={`notification-icon tone-${tone}`} aria-hidden="true"><Icon size={size} strokeWidth={2} /></span>;
}
