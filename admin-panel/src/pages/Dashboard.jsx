import React, { useState, useEffect, Suspense, lazy, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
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
  Download,
  FileText,
  RotateCcw,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { fetchAnalytics } from '../services/api';
import { useAdminSettings } from '../context/AdminSettingsContext';
import { useAuth } from '../context/AuthContext';

const DashboardRevenueCharts = lazy(() => import('./DashboardRevenueCharts'));

const toDateKey = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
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
    const row = { ...base, date: d.toISOString().slice(0, 10), _isFilled: !mapped.has(key) };
    numericKeys.forEach((k) => {
      row[k] = Number(base[k] || 0);
    });
    filled.push(row);
  }
  return filled;
};

const StatCard = ({icon,label,value,trendLabel}) => <div className="card dashboard-stat"><div className="dashboard-stat-label"><span>{label}</span>{icon}</div><div className="dashboard-stat-value">{value}</div><p className="dashboard-stat-note">{trendLabel}</p></div>;

export default function Dashboard() {
  const { siteName } = useAdminSettings();
  const { user } = useAuth();
  const role = user?.role || 'store_manager';
  const isMarketing = role === 'marketing';
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [chartRange, setChartRange] = useState(30);
  const [chartMode, setChartMode] = useState('area');
  const hasLoadedAnalytics = useRef(false);
  
  const exportFinancialReport = () => {
    if (!data) return;
    
    let csvRows = [];
    
    // Title & Metadata
    csvRows.push("ELECTRCOM FINANCIAL LEDGER REPORT");
    csvRows.push(`Generated On,${new Date().toLocaleString()}`);
    csvRows.push("");
    
    // Key Financial Metrics
    csvRows.push("KEY FINANCIAL METRICS");
    csvRows.push(`Metric,Value (GHS)`);
    csvRows.push(`Gross Revenue,${data.total_revenue || 0}`);
    csvRows.push(`Total Refunds (Outflow),-${data.total_refunds || 0}`);
    csvRows.push(`Net Audited Revenue,${data.net_revenue || 0}`);
    csvRows.push(`POS Transactions,${data.revenue_pos || 0}`);
    csvRows.push(`Online Transactions,${data.revenue_online || 0}`);
    csvRows.push(`Average Order Value,${data.avg_order_value || 0}`);
    csvRows.push(`Total Returns Volume Count,${data.total_returns_count || 0}`);
    csvRows.push(`Total Approved Refunds Count,${data.total_refunds_count || 0}`);
    csvRows.push("");
    
    // Daily Revenue Velocity (Last 30 Days)
    csvRows.push("DAILY REVENUE VELOCITY (LAST 30 DAYS)");
    csvRows.push("Date,Online Revenue (GHS),POS Revenue (GHS),Total Daily Revenue (GHS)");
    if (Array.isArray(data.revenue_chart)) {
      data.revenue_chart.forEach(row => {
        csvRows.push(`${row.date},${row.online_revenue || 0},${row.pos_revenue || 0},${row.daily_revenue || 0}`);
      });
    }
    csvRows.push("");
    
    // Top Categories
    csvRows.push("TOP PRODUCT CATEGORIES BY REVENUE");
    csvRows.push("Category,Revenue (GHS)");
    if (Array.isArray(data.sales_by_category)) {
      data.sales_by_category.forEach(row => {
        csvRows.push(`"${String(row.category || '').replace(/"/g, '""')}",${row.revenue || 0}`);
      });
    }
    csvRows.push("");
    
    // Recent Transactions
    csvRows.push("RECENT TRANSACTIONS AUDIT TRAIL");
    csvRows.push("Order ID,Customer,Total Amount (GHS),Fulfillment Type,Status");
    if (Array.isArray(data.recent_activity)) {
      data.recent_activity.forEach(row => {
        csvRows.push(`ORD-${row.id},"${(row.customer_name || 'Walk-in').replace(/"/g, '""')}",${row.total_amount},${row.order_type || 'online'},${row.status}`);
      });
    }
    csvRows.push("");

    // Recent Refunds Audit Trail
    csvRows.push("REFUNDS AUDIT TRAIL");
    csvRows.push("Refund ID,Order ID,Amount (GHS),Refund Method,Status,Created At,Approved By,Note");
    if (Array.isArray(data.recent_refunds)) {
      data.recent_refunds.forEach(row => {
        csvRows.push(`${row.id},ORD-${row.order_id},${row.amount},${row.method},${row.status},${row.created_at},"${(row.approved_by_name || 'System').replace(/"/g, '""')}","${(row.note || '').replace(/"/g, '""')}"`);
      });
    }
    
    const csvContent = "\uFEFF" + csvRows.join("\r\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `electrcom_financial_ledger_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const exportFinancialReportWord = () => {
    if (!data) return;

    let revenueChartRows = '';
    if (Array.isArray(data.revenue_chart)) {
      data.revenue_chart.forEach(row => {
        revenueChartRows += '<tr>' +
          '<td>' + row.date + '</td>' +
          '<td style="text-align: right;">GH₵ ' + Number(row.online_revenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) + '</td>' +
          '<td style="text-align: right;">GH₵ ' + Number(row.pos_revenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) + '</td>' +
          '<td style="text-align: right; font-weight: bold;">GH₵ ' + Number(row.daily_revenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) + '</td>' +
          '</tr>';
      });
    } else {
      revenueChartRows = '<tr><td colspan="4">No daily velocity logs found.</td></tr>';
    }

    let salesByCategoryRows = '';
    if (Array.isArray(data.sales_by_category)) {
      data.sales_by_category.forEach(row => {
        salesByCategoryRows += '<tr>' +
          '<td>' + (row.category || 'Uncategorized') + '</td>' +
          '<td style="text-align: right; font-weight: bold;">GH₵ ' + Number(row.revenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) + '</td>' +
          '</tr>';
      });
    } else {
      salesByCategoryRows = '<tr><td colspan="2">No category logs found.</td></tr>';
    }

    let recentActivityRows = '';
    if (Array.isArray(data.recent_activity)) {
      data.recent_activity.forEach(row => {
        recentActivityRows += '<tr>' +
          '<td><strong>#ORD-' + row.id + '</strong></td>' +
          '<td>' + (row.customer_name || 'Walk-in Customer') + '</td>' +
          '<td style="text-align: right; font-weight: bold;">GH₵ ' + Number(row.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) + '</td>' +
          '<td style="text-transform: uppercase; font-size: 8pt;">' + (row.order_type || 'online') + '</td>' +
          '<td style="font-weight: bold; color: ' + (row.status === 'completed' || row.status === 'delivered' ? '#10b981' : '#f59e0b') + ';">' + row.status + '</td>' +
          '</tr>';
      });
    } else {
      recentActivityRows = '<tr><td colspan="5">No recent activity logs found.</td></tr>';
    }

    let recentRefundsRows = '';
    if (Array.isArray(data.recent_refunds) && data.recent_refunds.length > 0) {
      data.recent_refunds.forEach(row => {
        recentRefundsRows += '<tr>' +
          '<td><strong>#REF-' + row.id + '</strong></td>' +
          '<td>#ORD-' + row.order_id + '</td>' +
          '<td style="text-align: right; font-weight: bold; color: #ef4444;">GH₵ ' + Number(row.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) + '</td>' +
          '<td style="text-transform: uppercase; font-size: 8pt;">' + row.method + '</td>' +
          '<td style="font-weight: bold; color: ' + (row.status === 'processed' ? '#10b981' : '#ef4444') + ';">' + row.status + '</td>' +
          '<td>' + row.created_at + '</td>' +
          '<td>' + (row.approved_by_name || 'System') + '</td>' +
          '<td><i>' + (row.note || 'None') + '</i></td>' +
          '</tr>';
      });
    } else {
      recentRefundsRows = '<tr><td colspan="8" style="text-align: center;">No refund audit trails logged.</td></tr>';
    }

    const htmlContent = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8">
        <title>ElectrCom Financial Ledger Audit Report</title>
        <style>
          body {
            font-family: 'Segoe UI', Arial, sans-serif;
            color: #333333;
            line-height: 1.6;
          }
          h1 {
            color: #1e3a8a;
            font-size: 24pt;
            border-bottom: 2px solid #1e3a8a;
            padding-bottom: 5px;
            margin-bottom: 5px;
          }
          .subtitle {
            color: #666666;
            font-size: 11pt;
            margin-bottom: 30px;
          }
          h2 {
            color: #1e3a8a;
            font-size: 16pt;
            margin-top: 25px;
            margin-bottom: 10px;
            border-bottom: 1px solid #e5e7eb;
            padding-bottom: 3px;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 20px;
            font-size: 10pt;
          }
          th {
            background-color: #1e3a8a;
            color: #ffffff;
            font-weight: bold;
            text-align: left;
            padding: 8px;
            border: 1px solid #d1d5db;
          }
          td {
            padding: 8px;
            border: 1px solid #d1d5db;
          }
          tr:nth-child(even) {
            background-color: #f9fafb;
          }
          .metric-name {
            font-weight: bold;
            width: 50%;
          }
          .metric-value {
            text-align: right;
            font-weight: bold;
          }
          .refund-row {
            color: #ef4444;
          }
          .footer {
            margin-top: 40px;
            font-size: 8pt;
            color: #999999;
            text-align: center;
            border-top: 1px dashed #cccccc;
            padding-top: 10px;
          }
        </style>
      </head>
      <body>
        <h1>ELECTRCOM FINANCIAL LEDGER REPORT</h1>
        <div class="subtitle">
          <strong>Generated On:</strong> ${new Date().toLocaleString()}<br/>
          <strong>Auditing Scope:</strong> Regional Revenue, Returns, & Cashflow Reversals
        </div>

        <h2>KEY FINANCIAL METRICS</h2>
        <table>
          <thead>
            <tr>
              <th>Financial Metric</th>
              <th style="text-align: right;">Value</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="metric-name">Gross Revenue</td>
              <td class="metric-value">GH₵ ${Number(data.total_revenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
            </tr>
            <tr class="refund-row">
              <td class="metric-name">Total Refunds (Outflow)</td>
              <td class="metric-value">- GH₵ ${Number(data.total_refunds || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
            </tr>
            <tr>
              <td class="metric-name" style="background-color: #f0fdf4; color: #15803d;">Net Audited Revenue</td>
              <td class="metric-value" style="background-color: #f0fdf4; color: #15803d;">GH₵ ${Number(data.net_revenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
            </tr>
            <tr>
              <td class="metric-name">POS Sales Outflow Volume</td>
              <td class="metric-value">GH₵ ${Number(data.revenue_pos || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
            </tr>
            <tr>
              <td class="metric-name">Online Sales Outflow Volume</td>
              <td class="metric-value">GH₵ ${Number(data.revenue_online || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
            </tr>
            <tr>
              <td class="metric-name">Average Order Value (AOV)</td>
              <td class="metric-value">GH₵ ${Number(data.avg_order_value || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
            </tr>
            <tr>
              <td class="metric-name">Total Returns Volume Count</td>
              <td class="metric-value">${data.total_returns_count || 0} items</td>
            </tr>
            <tr>
              <td class="metric-name">Total Approved Refunds Count</td>
              <td class="metric-value">${data.total_refunds_count || 0} transactions</td>
            </tr>
          </tbody>
        </table>

        <h2>DAILY REVENUE VELOCITY (LAST 30 DAYS)</h2>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th style="text-align: right;">Online Revenue</th>
              <th style="text-align: right;">POS Revenue</th>
              <th style="text-align: right;">Total Daily Revenue</th>
            </tr>
          </thead>
          <tbody>
            ${revenueChartRows}
          </tbody>
        </table>

        <h2>TOP PRODUCT CATEGORIES BY REVENUE</h2>
        <table>
          <thead>
            <tr>
              <th>Category Name</th>
              <th style="text-align: right;">Revenue Contributed</th>
            </tr>
          </thead>
          <tbody>
            ${salesByCategoryRows}
          </tbody>
        </table>

        <h2>RECENT TRANSACTION AUDIT TRAIL</h2>
        <table>
          <thead>
            <tr>
              <th>Order ID</th>
              <th>Customer Name</th>
              <th style="text-align: right;">Total Amount</th>
              <th>Fulfillment Type</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${recentActivityRows}
          </tbody>
        </table>

        <h2>REFUNDS & REVERSALS AUDIT TRAIL</h2>
        <table>
          <thead>
            <tr>
              <th>Refund ID</th>
              <th>Order ID</th>
              <th style="text-align: right;">Amount</th>
              <th>Refund Method</th>
              <th>Status</th>
              <th>Created At</th>
              <th>Approved By</th>
              <th>Auditor Note</th>
            </tr>
          </thead>
          <tbody>
            ${recentRefundsRows}
          </tbody>
        </table>

        <div class="footer">
          ElectrCom Administration & Auditing Protocol &copy; ${new Date().getFullYear()}. All Rights Reserved. Confidential financial records.
        </div>
      </body>
      </html>
    `;

    const blob = new Blob(['\ufeff' + htmlContent], {
      type: 'application/msword;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `electrcom_financial_ledger_${new Date().toISOString().slice(0, 10)}.doc`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const loadAnalytics = async (isInitial = false) => {
    try {
      if (isInitial) setLoading(true);
      const res = await fetchAnalytics();
      if (res.success) {
        setData(res.data);
        setError(null);
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError('Connection failed');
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
        <Activity className="animate-pulse" size={48} color="var(--primary-blue)" />
        <p>Synchronizing Analytics...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card glass animate-fade-in" style={{ padding: '60px', textAlign: 'center', margin: '40px auto', maxWidth: '500px' }}>
        <AlertTriangle size={48} color="var(--danger)" style={{ marginBottom: '24px' }} />
        <h2 style={{ fontSize: '24px', fontWeight: 800 }}>Analytics Unavailable</h2>
        <p style={{ color: 'var(--text-muted)', margin: '16px 0' }}>{error}</p>
        <button className="btn btn-primary btn-compact" onClick={() => loadAnalytics(true)}>Retry Connection</button>
      </div>
    );
  }

  const filteredRevenueChart = buildFilledSeries(data?.revenue_chart, chartRange, ['online_revenue', 'pos_revenue']);
  const suggestedActions = [
    (data?.low_stock_count || 0) > 0 ? {
      level: 'high',
      title: 'Prioritize restock workflow',
      detail: `${data.low_stock_count} products are low in stock and may block new sales.`,
      actionPath: '/catalog',
    } : null,
    !isMarketing && (data?.strategic_insights?.ship_efficiency || 0) > 24 ? {
      level: 'medium',
      title: 'Speed up dispatch operations',
      detail: `Average dispatch time is ${data.strategic_insights.ship_efficiency} hours. Consider assigning more picker capacity.`,
      actionPath: '/sales',
    } : null,
    Number(data?.revenue_online || 0) < Number(data?.revenue_pos || 0) * 0.5 ? {
      level: 'medium',
      title: 'Boost online conversion',
      detail: 'Online sales are trailing POS sales significantly. Consider a targeted broadcast campaign and homepage offers.',
      actionPath: '/marketing',
    } : null,
    (data?.total_customers || 0) > 0 && (data?.total_orders || 0) / (data?.total_customers || 1) < 1.2 ? {
      level: 'low',
      title: 'Increase repeat purchase rate',
      detail: 'Customer-to-order ratio suggests low repeat buying. Add loyalty offers or reorder reminders.',
      actionPath: '/marketing',
    } : null,
  ].filter(Boolean).slice(0, 3);
  const formatChartTick = (value) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    if (chartRange === 7) return d.toLocaleString('en-US', { weekday: 'short' });
    return `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })}`;
  };

  return <div className="dashboard-page">
    <header className="admin-page-heading"><div><span className="admin-eyebrow">Your store at a glance</span><h1>Store overview</h1><p>Orders, revenue and the next things to take care of at {siteName}.</p></div><div className="admin-heading-actions">{['super','store_manager','accountant'].includes(role)&&<><button className="btn" onClick={exportFinancialReportWord}><FileText size={14}/> Word report</button><button className="btn" onClick={exportFinancialReport}><Download size={14}/> Export CSV</button></>}<button className="btn" onClick={()=>loadAnalytics(false)} aria-label="Refresh overview"><RotateCcw size={14}/></button></div></header>
    <div className="dashboard-stats"><StatCard icon={<DollarSign size={18}/>} label="Revenue" value={`GH₵ ${Number(data?.total_revenue||0).toLocaleString()}`} trendLabel="Recorded sales revenue"/><StatCard icon={<ShoppingBag size={18}/>} label="Orders" value={Number(data?.total_orders||0).toLocaleString()} trendLabel="Across your store"/><StatCard icon={<Users size={18}/>} label="Customers" value={Number(data?.total_customers||0).toLocaleString()} trendLabel="Registered customers"/><StatCard icon={<Clock size={18}/>} label={isMarketing?'Online revenue':'Pending orders'} value={isMarketing?`GH₵ ${Number(data?.revenue_online||0).toLocaleString()}`:Number(data?.pending_orders||0).toLocaleString()} trendLabel={isMarketing?'From the storefront':'Awaiting processing'}/></div>
    <div className="dashboard-main-grid"><Suspense fallback={<div className="card" style={{minHeight:350}}>Loading revenue chart…</div>}><DashboardRevenueCharts filteredRevenueChart={filteredRevenueChart} chartRange={chartRange} setChartRange={setChartRange} chartMode={chartMode} setChartMode={setChartMode} formatChartTick={formatChartTick}/></Suspense>
      <section className="card"><div className="dashboard-section-heading"><div><h3>Needs attention</h3><p>A few useful next steps.</p></div><span className="admin-status-pill">{suggestedActions.length} {suggestedActions.length===1?'item':'items'}</span></div>{suggestedActions.length?suggestedActions.map(item=><button key={item.title} className="dashboard-action" style={{background:'transparent',borderWidth:'1px 0 0',borderColor:'var(--border-light)',width:'100%',textAlign:'left'}} onClick={()=>navigate(item.actionPath)}><strong>{item.title}<ArrowUpRight size={15}/></strong><small>{item.detail}</small></button>):<div className="dashboard-empty"><ShieldCheck size={23} style={{color:'var(--success)',marginBottom:14}}/><strong>You’re all caught up</strong>No actions are flagged by the current store data.</div>}</section>
    </div>
    <section className="card"><div className="dashboard-section-heading"><div><h3>Recent orders</h3><p>The latest activity across your sales channels.</p></div>{!isMarketing&&<button className="btn" onClick={()=>navigate('/sales')}>View orders <ArrowUpRight size={14}/></button>}</div>{data?.recent_activity?.length?<div className="table-container"><table><thead><tr><th>Order</th><th>Customer</th><th>Channel</th><th>Status</th><th style={{textAlign:'right'}}>Amount</th></tr></thead><tbody>{data.recent_activity.slice(0,8).map(order=><tr key={order.id}><td>#{order.id}</td><td>{order.customer_name||'Walk-in customer'}</td><td>{order.order_type==='pos'?'In store':'Online'}</td><td><span className="admin-status-pill">{order.status}</span></td><td style={{textAlign:'right'}}>GH₵ {Number(order.total_amount||0).toFixed(2)}</td></tr>)}</tbody></table></div>:<div className="dashboard-empty"><ShoppingBag size={25} style={{marginBottom:14}}/><strong>No orders yet</strong>New orders will appear here when customers start shopping.</div>}</section>
    <section className="card"><div className="dashboard-section-heading"><div><h3>Sales channels</h3><p>Recorded revenue by checkout channel.</p></div></div><div className="admin-policy-grid"><div><span>Online store</span><strong>GH₵ {Number(data?.revenue_online||0).toLocaleString()}</strong></div>{!isMarketing&&<div><span>Point of sale</span><strong>GH₵ {Number(data?.revenue_pos||0).toLocaleString()}</strong></div>}</div></section>
  </div>;
}
