import React from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ToolHeading, ToolEmpty } from "../components/tools/ToolUI";
import AbandonedCartManager from "./AbandonedCartManager";
import SliderManager from "./SliderManager";
import CouponManager from "./CouponManager";
import ReviewManager from "./ReviewManager";
import BroadcastManager from "./BroadcastManager";
import BroadcastDeliveryAnalytics from "./BroadcastDeliveryAnalytics";
export default function MarketingHub() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const promotions = ["super", "store_manager", "marketing"].includes(
      user?.role,
    ),
    reviews = ["super", "store_manager", "accountant"].includes(user?.role);
  const tabs = [
    ...(promotions
      ? [
          { id: "coupons", label: "Coupons", view: <CouponManager /> },
          { id: "carts", label: "Saved carts", view: <AbandonedCartManager /> },
          { id: "slider", label: "Hero slider", view: <SliderManager /> },
        ]
      : []),
    ...(reviews
      ? [{ id: "reviews", label: "Reviews", view: <ReviewManager /> }]
      : []),
    ...(promotions
      ? [
          { id: "broadcast", label: "Broadcasts", view: <BroadcastManager /> },
          {
            id: "delivery",
            label: "Delivery analytics",
            view: <BroadcastDeliveryAnalytics />,
          },
        ]
      : []),
  ];
  const active = tabs.find((t) => t.id === params.get("tool")) || tabs[0];
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Content & growth"
        title="Marketing workspace"
        description="Manage offers, storefront content and customer communications."
      />
      {active ? (
        <>
          <div
            className="tool-editor-tabs"
            role="tablist"
            aria-label="Marketing tools"
          >
            {tabs.map((t) => (
              <button
                role="tab"
                aria-selected={active.id === t.id}
                className={active.id === t.id ? "active" : ""}
                key={t.id}
                onClick={() => setParams({ tool: t.id })}
              >
                {t.label}
              </button>
            ))}
          </div>
          {active.view}
        </>
      ) : (
        <ToolEmpty title="Access restricted">
          Your role does not have access to marketing tools.
        </ToolEmpty>
      )}
    </div>
  );
}
