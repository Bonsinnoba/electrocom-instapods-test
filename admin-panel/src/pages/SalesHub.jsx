import React from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import PickingWorkspace from "./PickingWorkspace";
import OrderManager from "./OrderManager";
import CorporateWorkspace from "./CorporateWorkspace";
import ReturnManager from "./ReturnManager";
import AbandonedCartManager from "./AbandonedCartManager";
import MissingItemsManager from "./MissingItemsManager";
export default function SalesHub() {
  const { user } = useAuth(),
    [params, setParams] = useSearchParams(),
    role = user?.role;
  const tabs =
    role === "marketing"
      ? []
      : [
          ["orders", role === "picker" ? "Picking queue" : "Orders"],
          ...(["super", "store_manager"].includes(role)
            ? [["returns", "Returns"]]
            : []),
          ...(["super", "store_manager", "accountant"].includes(role) ? [["corporate", "Quotes & invoices"]] : []),
          ...(["super", "store_manager", "accountant"].includes(role)
            ? [
                ["abandoned", "Saved carts"],
                ["missing-items", "Missing items"],
              ]
            : []),
        ];
  const tab = tabs.some(([id]) => id === params.get("tool"))
    ? params.get("tool")
    : "orders";
  if(role === "picker") return <PickingWorkspace/>;
  if (!tabs.length) return <p>Sales access is not available for your role.</p>;
  return (
    <div className="tool-workspace">
      <header>
        <span className="admin-eyebrow">OPERATIONS</span>
        <h1>Sales & fulfilment</h1>
      </header>
      <nav className="tool-editor-tabs" aria-label="Sales tools">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            aria-current={tab === id ? "page" : undefined}
            aria-selected={tab === id}
            onClick={() => setParams({ tool: id })}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === "orders" ? (
        <OrderManager />
      ) : tab === "corporate" ? (
        <CorporateWorkspace />
      ) : tab === "returns" ? (
        <ReturnManager />
      ) : tab === "abandoned" ? (
        <AbandonedCartManager />
      ) : (
        <MissingItemsManager />
      )}
    </div>
  );
}
