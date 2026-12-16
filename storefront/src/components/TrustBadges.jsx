import React from 'react';
import { Shield, Truck, RotateCcw, CreditCard, Lock, HeadphonesIcon } from 'lucide-react';

const ALL_BADGES = [
  {
    icon: Lock,
    title: 'Clear checkout totals',
    description: 'Review item prices, tax and shipping fees before placing an order.'
  },
  {
    icon: Truck,
    title: 'Pickup options',
    description: 'Available pickup locations and fees are shown at checkout.'
  },
  {
    icon: RotateCcw,
    title: 'Return information',
    description: 'Review the published return information and available order actions.'
  },
  {
    icon: CreditCard,
    title: 'Payment options',
    description: 'Checkout shows the payment methods currently available for your order.'
  },
  {
    icon: Shield,
    title: 'Order status',
    description: 'See the payment and fulfilment status recorded for your order.'
  },
  {
    icon: HeadphonesIcon,
    title: 'Contact our team',
    description: 'Use the phone, WhatsApp or email details listed on Support.'
  }
];

/**
 * TrustBadges — renders a "Why Shop With Us" card.
 *
 * Props:
 *   slice?: [start, end]  — which subset of badges to show (default: all)
 *   showFooter?: boolean  — show the decorative footer (default: true when slice is undefined)
 */
export default function TrustBadges({ slice, showFooter }) {
  const badges = slice ? ALL_BADGES.slice(slice[0], slice[1]) : ALL_BADGES;
  const displayFooter = showFooter ?? !slice; // footer shown by default only when rendering all badges

  return (
    <div className="glass" style={{
      padding: '16px',
      borderRadius: '16px',
      background: 'var(--bg-surface)',
      border: '1px solid var(--border-light)'
    }}>
      <h3 style={{
        fontSize: '15px',
        fontWeight: 700,
        margin: '0 0 12px',
        color: 'var(--text-main)',
        textAlign: 'center'
      }}>
        Why Shop With Us
      </h3>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {badges.map((badge, index) => {
          const Icon = badge.icon;
          return (
            <div
              key={index}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '12px',
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'var(--bg-main)',
                transition: 'all 0.2s'
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.transform = 'translateX(4px)';
                e.currentTarget.style.background = 'var(--bg-surface)';
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.transform = 'translateX(0)';
                e.currentTarget.style.background = 'var(--bg-main)';
              }}
            >
              <div style={{
                width: '34px',
                height: '34px',
                borderRadius: '8px',
                background: 'rgba(59, 130, 246, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                color: 'var(--primary-blue)'
              }}>
                <Icon size={17} />
              </div>

              <div style={{ flex: 1 }}>
                <div style={{
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--text-main)',
                  marginBottom: '2px'
                }}>
                  {badge.title}
                </div>
                <div style={{
                  fontSize: '11px',
                  color: 'var(--text-muted)',
                  lineHeight: '1.4'
                }}>
                  {badge.description}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {displayFooter && (
        <div style={{
          marginTop: '14px',
          paddingTop: '14px',
          borderTop: '1px solid var(--border-light)',
          textAlign: 'center'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            fontSize: '12px',
            color: 'var(--text-muted)'
          }}>
            <span>Product details and order status are available in the storefront.</span>
          </div>
        </div>
      )}
    </div>
  );
}
