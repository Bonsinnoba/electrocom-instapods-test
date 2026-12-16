import React from 'react';
import { useNotifications } from '../hooks/useNotifications';
import { X, CheckCircle, Info, AlertTriangle, AlertCircle } from 'lucide-react';

const Toast = ({ toast, onRemove }) => {
  const icons = {
    success: <CheckCircle size={18} />,
    info: <Info size={18} />,
    warning: <AlertTriangle size={18} />,
    error: <AlertCircle size={18} />
  };

  return (
    <div className={`store-toast store-toast--${toast.type || 'info'}`} role={toast.type === 'error' ? 'alert' : 'status'}>
      <span className="store-toast-icon" aria-hidden="true">{icons[toast.type] || icons.info}</span>
      <div className="store-toast-message">{toast.text}</div>
      <button 
        type="button"
        className="store-toast-close"
        onClick={() => onRemove(toast.id)}
        aria-label="Dismiss notification"
      >
        <X size={15} />
      </button>
    </div>
  );
};

export default function ToastContainer() {
  const { toasts, removeToast } = useNotifications();

  if (toasts.length === 0) return null;

  return (
    <div className="store-toast-stack" aria-live="polite" aria-relevant="additions">
      {toasts.map(toast => (
        <Toast key={toast.id} toast={toast} onRemove={removeToast} />
      ))}
    </div>
  );
}
