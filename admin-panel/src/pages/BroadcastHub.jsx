import React from "react";
import { useSearchParams } from "react-router-dom";
import BroadcastManager from "./BroadcastManager";
import BroadcastDeliveryAnalytics from "./BroadcastDeliveryAnalytics";
export default function BroadcastHub() {
  const [params, setParams] = useSearchParams();
  const report = params.get("tool") === "outcomes";
  return (
    <div className="tool-workspace">
      <div
        className="tool-editor-tabs"
        role="tablist"
        aria-label="Communication tools"
      >
        <button
          role="tab"
          aria-selected={!report}
          className={!report ? "active" : ""}
          onClick={() => setParams({ tool: "compose" })}
        >
          Compose & reviews
        </button>
        <button
          role="tab"
          aria-selected={report}
          className={report ? "active" : ""}
          onClick={() => setParams({ tool: "outcomes" })}
        >
          Queue outcomes
        </button>
      </div>
      {report ? <BroadcastDeliveryAnalytics /> : <BroadcastManager />}
    </div>
  );
}
