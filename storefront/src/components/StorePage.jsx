import TransitionLink from './TransitionLink';

export function StorePageHeader({ title, description, eyebrow = 'ElectroCom store', children }) {
  return <header className="store-page-header"><div><span className="store-page-eyebrow">{eyebrow}</span><h1>{title}</h1>{description && <p>{description}</p>}</div>{children && <div className="store-page-header-actions">{children}</div>}</header>;
}

export function StoreEmptyState({ icon, title, description, action, to, onAction }) {
  return <div className="store-empty-state">{icon && <div className="store-empty-icon">{icon}</div>}<h2>{title}</h2><p>{description}</p>{action && (to ? <TransitionLink to={to} className="store-page-primary">{action}</TransitionLink> : <button type="button" className="store-page-primary" onClick={onAction}>{action}</button>)}</div>;
}
