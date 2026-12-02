import React, { useState } from "react";
import { useAuth } from "../context/AuthContext";
import ProductManager from "./ProductManager";
import CategoryManager from "./CategoryManager";
import BulkShelvingTool from "./BulkShelvingTool";
export default function InventoryHub() {
  const { user } = useAuth(),
    [tab, setTab] = useState("products");
  if (!["super", "store_manager", "marketing"].includes(user?.role))
    return <p>Catalog access is not available for your role.</p>;
  const tabs = [
    ["products", "Product Catalog"],
    ["categories", "Categories"],
    ...(["super", "store_manager"].includes(user.role)
      ? [["shelving", "Bulk shelving"]]
      : []),
  ];
  return (
    <div className="tool-workspace">
      <header>
        <span className="admin-eyebrow">OPERATIONS</span>
        <h1>Catalog & inventory</h1>
        <p className="tool-note">
          Products, availability, and warehouse organization.
        </p>
      </header>
      <nav className="tool-editor-tabs" aria-label="Inventory tools">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            aria-current={tab === id ? "page" : undefined}
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === "products" ? (
        <ProductManager />
      ) : tab === "categories" ? (
        <CategoryManager />
      ) : (
        <BulkShelvingTool />
      )}
    </div>
  );
}
