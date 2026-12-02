import React, { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import {
  X,
  AlertCircle,
  RefreshCw,
  Search,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
export function ToolHeading({ eyebrow, title, description, actions }) {
  return (
    <header className="tool-heading">
      <div>
        {eyebrow && <span className="admin-eyebrow">{eyebrow}</span>}
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      <div className="tool-actions">{actions}</div>
    </header>
  );
}
export function ToolError({ message, retry }) {
  return message ? (
    <div className="tool-error" role="alert">
      <AlertCircle size={17} />
      <span>{message}</span>
      {retry && (
        <button className="btn" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  ) : null;
}
export function ToolEmpty({ title, children, action }) {
  return (
    <div className="tool-empty">
      <strong>{title}</strong>
      <p>{children}</p>
      {action}
    </div>
  );
}
export function ToolLoading() {
  return (
    <div className="tool-empty" role="status">
      <RefreshCw className="animate-spin" size={19} />
      <p>Loading records…</p>
    </div>
  );
}
export function ToolSearch({
  value,
  onChange,
  placeholder = "Search records",
  label = "Search",
}) {
  return (
    <label className="tool-search">
      <Search size={16} />
      <input
        aria-label={label}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function Pagination({ page, total, pageSize, onChange }) {
  const count = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="tool-pagination">
      <span>
        {total
          ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`
          : "0 records"}
      </span>
      <div>
        <button
          className="btn"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft size={15} />
        </button>
        <span>
          Page {page} of {count}
        </span>
        <button
          className="btn"
          aria-label="Next page"
          disabled={page >= count}
          onClick={() => onChange(page + 1)}
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}
export function Field({ label, hint, error, children }) {
  const id = useId();
  return (
    <label className="tool-field">
      <span id={id}>{label}</span>
      {React.isValidElement(children)
        ? React.cloneElement(children, {
            "aria-labelledby": id,
            "aria-describedby": hint || error ? id + "-hint" : undefined,
          })
        : children}
      {(hint || error) && (
        <small
          id={id + "-hint"}
          className={error ? "tool-field-error" : undefined}
        >
          {error || hint}
        </small>
      )}
    </label>
  );
}
export function Badge({ tone = "neutral", children }) {
  return <span className={"tool-badge tone-" + tone}>{children}</span>;
}
export function ToolDialog({
  title,
  subtitle,
  children,
  footer,
  onClose,
  wide = false,
  busy = false,
}) {
  const heading = useId(),
    ref = useRef(null),
    close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement,
      root = document.getElementById("root"),
      inert = root?.inert,
      overflow = document.body.style.overflow;
    if (root) root.inert = true;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() =>
      ref.current
        ?.querySelector("input:not([type=hidden]),select,textarea,button")
        ?.focus(),
    );
    const key = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
      }
      if (e.key === "Tab") {
        const list = [
          ...ref.current.querySelectorAll(
            'button,input,textarea,select,a[href],[tabindex="0"]',
          ),
        ].filter((x) => !x.disabled && x.getClientRects().length);
        const first = list[0],
          last = list.at(-1);
        if (!list.length) {
          e.preventDefault();
          return;
        }
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            !ref.current.contains(document.activeElement))
        ) {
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
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", key);
      if (root) root.inert = inert;
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return createPortal(
    <div
      className="tool-dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        className={"tool-dialog" + (wide ? " is-wide" : "")}
      >
        <header>
          <div>
            <h2 id={heading}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="tool-icon-button"
            aria-label="Close dialog"
            disabled={busy}
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </header>
        <div className="tool-dialog-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </section>
    </div>,
    document.body,
  );
}
