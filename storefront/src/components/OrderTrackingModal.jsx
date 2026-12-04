import HandoverCode from './HandoverCode';
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Package, RefreshCw } from "lucide-react";
import {
  fetchOrderDetails,
  formatImageUrl,
  downloadInvoice,
} from "../services/api";
import { useSettings } from "../hooks/useSettings";
import OrderTimeline from "./OrderTimeline";
export default function OrderTrackingModal(props) {
  return props.isOpen ? (
    <OrderTrackingContent key={props.orderId} {...props} />
  ) : null;
}
function OrderTrackingContent({ orderId, onClose }) {
  const [order, setOrder] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const { formatPrice } = useSettings();
  const dialog = useRef(null);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchOrderDetails(orderId)
        .then((data) => {
          if (!cancelled) {
            setOrder(data);
            setError("");
          }
        })
        .catch(() => {
          if (!cancelled)
            setError(
              "Unable to refresh order progress. Your last recorded update is retained.",
            );
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    load();
    const focus = () => {
      if (document.visibilityState === "visible") load();
    };
    window.addEventListener("focus", focus);
    const timer = setInterval(focus, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, [orderId]);
  useEffect(() => {
    const previous = document.activeElement,
      root = document.getElementById("root"),
      overflow = document.body.style.overflow;
    if (root) root.inert = true;
    document.body.style.overflow = "hidden";
    dialog.current?.focus();
    const key = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
      if (e.key === "Tab") {
        const items = dialog.current?.querySelectorAll(
          'button,a[href],input,select,textarea,[tabindex="0"]',
        );
        if (!items?.length) {
          e.preventDefault();
          return;
        }
        const first = items[0],
          last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      if (root) root.inert = false;
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", key);
      previous?.focus?.();
    };
  }, [onClose]);
  return createPortal(
    <>
      <div className="order-tracking-backdrop" onClick={onClose} />
      <section
        className="order-tracking-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-tracking-title"
        tabIndex={-1}
        ref={dialog}
      >
        <header>
          <div>
            <small>Your order journey</small>
            <h2 id="order-tracking-title">Order #{orderId}</h2>
          </div>
          <button
            className="btn-icon"
            aria-label="Close order tracking"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>
        <div className="order-tracking-body">
          {error && <p role="alert">{error}</p>}
          {loading ? (
            <div role="status">
              <RefreshCw size={18} /> Loading your order journey…
            </div>
          ) : order ? (
            <>
              <OrderTimeline progress={order.progress} vertical />
              <HandoverCode orderId={order.id} status={order.status}/>
              <section className="order-tracking-items">
                <h3>Your items</h3>
                {order.items?.map((item, i) => (
                  <div key={i}>
                    {item.image_url ? (
                      <img src={formatImageUrl(item.image_url)} alt="" />
                    ) : (
                      <Package size={24} />
                    )}
                    <div>
                      <strong>{item.name}</strong>
                      {item.variant_sku && <small>{item.variant_sku}</small>}
                      {item.selected_color && <small>{item.selected_color}</small>}
                      <small>Quantity {item.qty}</small>
                    </div>
                    <span>
                      {formatPrice(Number(item.price) * Number(item.qty))}
                    </span>
                  </div>
                ))}
              </section>
              <div className="order-tracking-total">
                <span>Order total</span>
                <strong>{formatPrice(Number(order.total_amount))}</strong>
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => downloadInvoice(order.id).catch(error => setError(error.message))}
              >
                View invoice
              </button>
            </>
          ) : (
            <p>No order details are available.</p>
          )}
        </div>
      </section>
    </>,
    document.body,
  );
}
