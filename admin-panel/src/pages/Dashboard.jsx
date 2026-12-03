import React, { useState, useEffect, Suspense, lazy, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  DollarSign,
  ShoppingBag,
  Users,
  ArrowUpRight,
  TrendingUp,
  Calendar,
  Activity,
  Zap,
  Layers,
  AlertTriangle,
  FileText,
  RotateCcw,
  Clock,
  ShieldCheck,
} from "lucide-react";
import { fetchAnalytics } from "../services/api";
import { useAdminSettings } from "../context/AdminSettingsContext";
import { useAuth } from "../context/AuthContext";

const DashboardRevenueCharts = lazy(() => import("./DashboardRevenueCharts"));

const toDateKey = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const buildFilledSeries = (source, days, numericKeys) => {
  const list = Array.isArray(source) ? source : [];
  if (days !== 7) return list.slice(-days);
  const mapped = new Map();
  list.forEach((entry) => {
    const key = toDateKey(entry?.date);
    if (key) mapped.set(key, entry);
  });
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const filled = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = toDateKey(d);
    const base = mapped.get(key) || {};
    const row = {
      ...base,
      date: d.toISOString().slice(0, 10),
      _isFilled: !mapped.has(key),
    };
    numericKeys.forEach((k) => {
      row[k] = Number(base[k] || 0);
    });
    filled.push(row);
  }
  return filled;
};

const StatCard = ({ icon, label, value, trendLabel }) => (
  <div className="card dashboard-stat">
    <div className="dashboard-stat-label">
      <span>{label}</span>
      {icon}
    </div>
    <div className="dashboard-stat-value">{value}</div>
    <p className="dashboard-stat-note">{trendLabel}</p>
  </div>
);

export default function Dashboard() {
  const { siteName } = useAdminSettings();
  const { user } = useAuth();
  const role = user?.role || "store_manager";
  const isMarketing = role === "marketing";
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [chartRange, setChartRange] = useState(30);
  const [chartMode, setChartMode] = useState("area");
  const hasLoadedAnalytics = useRef(false);

  const loadAnalytics = async (isInitial = false, fresh = false) => {
    try {
      if (isInitial) setLoading(true);
      const res = await fetchAnalytics(fresh);
      if (res.success) {
        setData(res.data);
        setError(null);
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError("Connection failed");
    } finally {
      if (isInitial) setLoading(false);
    }
  };

  useEffect(() => {
    if (!hasLoadedAnalytics.current) {
      hasLoadedAnalytics.current = true;
      loadAnalytics(true);
      const interval = setInterval(() => loadAnalytics(false), 30000);
      return () => clearInterval(interval);
    }
  }, []);

  if (loading) {
    return (
      <div className="loading-state">
        <Activity
          className="animate-pulse"
          size={48}
          color="var(--primary-blue)"
        />
        <p>Synchronizing Analytics...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="card glass animate-fade-in"
        style={{
          padding: "60px",
          textAlign: "center",
          margin: "40px auto",
          maxWidth: "500px",
        }}
      >
        <AlertTriangle
          size={48}
          color="var(--danger)"
          style={{ marginBottom: "24px" }}
        />
        <h2 style={{ fontSize: "24px", fontWeight: 800 }}>
          Analytics Unavailable
        </h2>
        <p style={{ color: "var(--text-muted)", margin: "16px 0" }}>{error}</p>
        <button
          className="btn btn-primary btn-compact"
          onClick={() => loadAnalytics(true, true)}
        >
          Retry Connection
        </button>
      </div>
    );
  }

  const filteredRevenueChart = buildFilledSeries(
    data?.revenue_chart,
    chartRange,
    ["online_revenue", "pos_revenue"],
  );
  const suggestedActions = [
    (data?.low_stock_count || 0) > 0
      ? {
          level: "high",
          title: "Prioritize restock workflow",
          detail: `${data.low_stock_count} products are low in stock and may block new sales.`,
          actionPath: "/catalog",
        }
      : null,
    !isMarketing && (data?.strategic_insights?.ship_efficiency || 0) > 24
      ? {
          level: "medium",
          title: "Speed up dispatch operations",
          detail: `Average dispatch time is ${data.strategic_insights.ship_efficiency} hours. Consider assigning more picker capacity.`,
          actionPath: "/sales",
        }
      : null,
    Number(data?.revenue_online || 0) < Number(data?.revenue_pos || 0) * 0.5
      ? {
          level: "medium",
          title: "Boost online conversion",
          detail:
            "Online sales are trailing POS sales significantly. Consider a targeted broadcast campaign and homepage offers.",
          actionPath: "/marketing",
        }
      : null,
    (data?.total_customers || 0) > 0 &&
    (data?.total_orders || 0) / (data?.total_customers || 1) < 1.2
      ? {
          level: "low",
          title: "Increase repeat purchase rate",
          detail:
            "Customer-to-order ratio suggests low repeat buying. Add loyalty offers or reorder reminders.",
          actionPath: "/marketing",
        }
      : null,
  ]
    .filter(Boolean)
    .slice(0, 3);
  const formatChartTick = (value) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    if (chartRange === 7)
      return d.toLocaleString("en-US", { weekday: "short" });
    return `${d.getDate()} ${d.toLocaleString("en-US", { month: "short" })}`;
  };

  return (
    <div className="dashboard-page">
      <header className="admin-page-heading">
        <div>
          <span className="admin-eyebrow">Your store at a glance</span>
          <h1>Store overview</h1>
          <p>
            Orders, revenue and the next things to take care of at {siteName}.
          </p>
        </div>
        <div className="admin-heading-actions">
          {["super", "store_manager", "accountant"].includes(role) && (
            <button className="btn" onClick={() => navigate("/reports")}>
              <FileText size={14} /> Open reports
            </button>
          )}
          <button
            className="btn"
            onClick={() => loadAnalytics(false, true)}
            aria-label="Refresh overview"
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </header>
      <div className="tool-note">
        Overview snapshot: {data?.generated_at || "cached overview"}. Confirmed
        totals use processing/shipped/delivered/completed orders. The reporting
        workspace provides dated reconciliation and scoped exports.
      </div>
      <div className="dashboard-stats">
        <StatCard
          icon={<DollarSign size={18} />}
          label="Confirmed order totals"
          value={`GH₵ ${Number(data?.total_revenue || 0).toLocaleString()}`}
          trendLabel="Before refunds; includes tax and delivery"
        />
        <StatCard
          icon={<ShoppingBag size={18} />}
          label="Orders"
          value={Number(data?.total_orders || 0).toLocaleString()}
          trendLabel="Across your store"
        />
        <StatCard
          icon={<Users size={18} />}
          label="Customers"
          value={Number(data?.total_customers || 0).toLocaleString()}
          trendLabel="Registered customers"
        />
        <StatCard
          icon={<Clock size={18} />}
          label={isMarketing ? "Online revenue" : "Pending orders"}
          value={
            isMarketing
              ? `GH₵ ${Number(data?.revenue_online || 0).toLocaleString()}`
              : Number(data?.pending_orders || 0).toLocaleString()
          }
          trendLabel={
            isMarketing ? "From the storefront" : "Awaiting processing"
          }
        />
      </div>
      <div className="dashboard-main-grid">
        <Suspense
          fallback={
            <div className="card" style={{ minHeight: 350 }}>
              Loading revenue chart…
            </div>
          }
        >
          <DashboardRevenueCharts
            filteredRevenueChart={filteredRevenueChart}
            chartRange={chartRange}
            setChartRange={setChartRange}
            chartMode={chartMode}
            setChartMode={setChartMode}
            formatChartTick={formatChartTick}
          />
        </Suspense>
        <section className="card">
          <div className="dashboard-section-heading">
            <div>
              <h3>Needs attention</h3>
              <p>A few useful next steps.</p>
            </div>
            <span className="admin-status-pill">
              {suggestedActions.length}{" "}
              {suggestedActions.length === 1 ? "item" : "items"}
            </span>
          </div>
          {suggestedActions.length ? (
            suggestedActions.map((item) => (
              <button
                key={item.title}
                className="dashboard-action"
                style={{
                  background: "transparent",
                  borderWidth: "1px 0 0",
                  borderColor: "var(--border-light)",
                  width: "100%",
                  textAlign: "left",
                }}
                onClick={() => navigate(item.actionPath)}
              >
                <strong>
                  {item.title}
                  <ArrowUpRight size={15} />
                </strong>
                <small>{item.detail}</small>
              </button>
            ))
          ) : (
            <div className="dashboard-empty">
              <ShieldCheck
                size={23}
                style={{ color: "var(--success)", marginBottom: 14 }}
              />
              <strong>You’re all caught up</strong>No actions are flagged by the
              current store data.
            </div>
          )}
        </section>
      </div>
      <section className="card">
        <div className="dashboard-section-heading">
          <div>
            <h3>Recent orders</h3>
            <p>The latest activity across your sales channels.</p>
          </div>
          {!isMarketing && (
            <button className="btn" onClick={() => navigate("/sales")}>
              View orders <ArrowUpRight size={14} />
            </button>
          )}
        </div>
        {data?.recent_activity?.length ? (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Channel</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_activity.slice(0, 8).map((order) => (
                  <tr key={order.id}>
                    <td>#{order.id}</td>
                    <td>{order.customer_name || "Walk-in customer"}</td>
                    <td>
                      {order.order_type === "pos" ? "In store" : "Online"}
                    </td>
                    <td>
                      <span className="admin-status-pill">{order.status}</span>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      GH₵ {Number(order.total_amount || 0).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="dashboard-empty">
            <ShoppingBag size={25} style={{ marginBottom: 14 }} />
            <strong>No orders yet</strong>New orders will appear here when
            customers start shopping.
          </div>
        )}
      </section>
      <section className="card">
        <div className="dashboard-section-heading">
          <div>
            <h3>Sales channels</h3>
            <p>Recorded revenue by checkout channel.</p>
          </div>
        </div>
        <div className="admin-policy-grid">
          <div>
            <span>Online store</span>
            <strong>
              GH₵ {Number(data?.revenue_online || 0).toLocaleString()}
            </strong>
          </div>
          {!isMarketing && (
            <div>
              <span>Point of sale</span>
              <strong>
                GH₵ {Number(data?.revenue_pos || 0).toLocaleString()}
              </strong>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
