import React from "react";
import {
  Check,
  Clock,
  Package,
  ShieldCheck,
  Box,
  Truck,
  CheckCircle,
} from "lucide-react";
import "./OrderTimeline.css";
const icons = {
  confirmed: CheckCircle,
  picking: Package,
  inspection: ShieldCheck,
  packaging: Box,
  packed: Box,
  shipped: Truck,
  delivered: CheckCircle,
};
const dateLabel = (value) => {
  if (!value) return null;
  const date = new Date(
    /[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : value.replace(" ", "T") + "Z",
  );
  return Number.isNaN(date.getTime())
    ? null
    : new Intl.DateTimeFormat("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Africa/Accra",
      }).format(date) + " GMT";
};
export default function OrderTimeline({
  progress,
  compact = false,
  vertical = false,
}) {
  if (!progress)
    return (
      <div className="order-progress-unavailable">
        Detailed progress will appear when the next order update is recorded.
      </div>
    );
  const current = progress.steps?.find((s) => s.key === progress.current),
    special = ["pending", "cancelled"].includes(progress.current);
  if (compact)
    return (
      <div
        className="order-progress-compact"
        aria-label="Current order progress"
      >
        <span
          className={
            "order-progress-dot " +
            (progress.current === "cancelled" ? "is-cancelled" : "")
          }
        />
        <div>
          <strong>
            {special
              ? progress.current === "pending"
                ? "Awaiting payment"
                : "Order cancelled"
              : current?.label || "Order update"}
          </strong>
          <p>{progress.message}</p>
        </div>
      </div>
    );
  return (
    <section
      className={"order-progress" + (vertical ? " is-vertical" : "")}
      aria-label="Order progress"
    >
      <header className="order-progress-heading">
        <span className="order-progress-eyebrow">
          Every step, thoughtfully handled
        </span>
        <h3>
          {special
            ? progress.current === "pending"
              ? "Awaiting payment"
              : "Order cancelled"
            : current?.label || "Your order journey"}
        </h3>
        <p role="status">{progress.message}</p>
      </header>
      {progress.stock_exception && (
        <div className="order-progress-exception">
          Item availability needs attention. Check your order messages for any
          request from our team.
        </div>
      )}
      <ol className="order-progress-steps">
        {progress.steps?.map((step) => {
          const Icon =
            step.state === "complete" ? Check : icons[step.key] || Clock;
          const timestamp = dateLabel(step.date);
          return (
            <li
              key={step.key}
              className={"order-progress-step is-" + step.state}
              aria-current={step.state === "current" ? "step" : undefined}
            >
              <span className="order-progress-marker">
                <Icon size={18} strokeWidth={1.8} />
              </span>
              <div className="order-progress-copy">
                <strong>{step.label}</strong>
                <p>{step.message}</p>
                {timestamp ? (
                  <time dateTime={step.date}>{timestamp}</time>
                ) : (
                  <small>
                    {step.state === "current"
                      ? "Current stage"
                      : step.state === "complete"
                        ? "Recorded"
                        : "Awaiting update"}
                  </small>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="order-progress-footnote">
        Updates reflect recorded order events. All displayed times are GMT.
      </p>
    </section>
  );
}
