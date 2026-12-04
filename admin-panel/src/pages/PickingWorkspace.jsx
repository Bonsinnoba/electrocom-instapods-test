import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { adminToolRequest, formatImageUrl } from "../services/api";
import { RefundEditor } from "./ReturnManager";
import { useAuth } from "../context/AuthContext";
import {
  ToolHeading,
  ToolError,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Field,
  Badge,
  Pagination,
} from "../components/tools/ToolUI";
const labels = {
  queued: "Waiting for a picker",
  offered: "Awaiting acknowledgement",
  picking: "Picking",
  inspection: "Awaiting independent inspection",
  correction_wait: "Correction waiting",
  stock_hold: "Waiting for stock decision or refund",
  packaging: "Approved · packaging",
  ready: "Packed · ready for dispatch",
};
const findingSummary=value=>{try{const d=JSON.parse(value);return 'Expected '+d.expected+'; counted '+d.actual.quantity+'. '+d.inspector_note;}catch{return value;}};
export default function PickingWorkspace() {
  const { user, pinSession } = useAuth(),
    manager = ["super", "store_manager"].includes(user?.role);
  const [page, setPage] = useState(1),
    [stage, setStage] = useState("");
  const [data, setData] = useState(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState(null),
    [checks, setChecks] = useState({}),
    [reason, setReason] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [target, setTarget] = useState(""),
    [incident, setIncident] = useState(null),
    [customerFinding, setCustomerFinding] = useState(null),
    [confirmed, setConfirmed] = useState(false),
    [pending, setPending] = useState(null),
    [notice, setNotice] = useState(""),
    [clock, setClock] = useState(Date.now()),
    [serverOffset, setServerOffset] = useState(0);
  const [refundOrder,setRefundOrder]=useState(null);
  const [handoverOrder,setHandoverOrder]=useState(null);
  const generation = useRef(0);
  const load = useCallback(
    async (quiet = false) => {
      if (pinSession?.state !== "unlocked") return;
      const run = ++generation.current;
      if (!quiet) setLoading(true);
      try {
        const r = await adminToolRequest(
          "/admin_picking.php?" + new URLSearchParams({ page, stage }),
        );
        if (!Array.isArray(r.data?.orders) || !Array.isArray(r.data?.counts))
          throw new Error(
            "Unable to read the picking workspace response. Refresh to try again.",
          );
        if (run === generation.current) {
          setData(r.data);
          setServerOffset(r.data.server_time - Date.now());
          setError("");
          return r.data;
        }
      } catch (e) {
        if (run === generation.current) setError(e.message);
      } finally {
        if (run === generation.current) setLoading(false);
      }
    },
    [pinSession?.state, page, stage],
  );
  useEffect(() => {
    const ref = generation;
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load(true);
    }, 10000);
    return () => {
      ref.current++;
      clearInterval(timer);
    };
  }, [load]);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const save = async (body) => {
    const request = pending || { ...body, operation_key: crypto.randomUUID() };
    setPending(request);
    setBusy(true);
    setError("");
    try {
      const r = await adminToolRequest("/admin_picking.php", request);
      setPending(null);
      setSelected(null);
      setIncident(null);
      setCustomerFinding(null);
      setNotice(r.message);
      if (request.action === "dispatch") setHandoverOrder(request.order_id);
      const refreshed = await load(true);
      if (["claim_inspection", "inspect", "pack"].includes(request.action)) {
        const order = refreshed?.orders.find(o => Number(o.order_id) === Number(request.order_id));
        if (order) open(order);
      }
    } catch (e) {
      if (e.details?.data?.retryable === false) setPending(null);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const open = (order) => {
    setSelected(order);
    setChecks(
      Object.fromEntries(
        order.items.map((l) => [l.id, { missing: String(order.stage === "inspection" ? l.reported_missing || 0 : 0), checked: false, wrong_item: false, condition_issue: false, confirmed_missing: false, issuesOpen: order.stage === "inspection" && Number(l.reported_missing) > 0 }]),
      ),
    );
    setReason("");
    setReviewed(false);
    setTarget("");
    setError("");
  };
  const orderAction = (action, extra = {}) =>
    save({
      action,
      order_id: selected.order_id,
      expected_version: selected.version,
      ...extra,
    });
  const own = selected && Number(selected.picker_id) === Number(user?.id),
    inspectionOwner =
      selected && Number(selected.inspector_id) === Number(user?.id);
  const linePayload = selected?.items.map(l => ({
    line_id: Number(l.id), missing: checks[l.id]?.missing, checked: checks[l.id]?.checked || false,
    wrong_item: checks[l.id]?.wrong_item || false, condition_issue: checks[l.id]?.condition_issue || false,
    confirmed_missing: checks[l.id]?.confirmed_missing || false,
  }));
  const allChecked = selected?.items.every(l => checks[l.id]?.checked && checks[l.id]?.missing !== '' && Number(checks[l.id]?.missing)>=0 && Number(checks[l.id]?.missing)<=Number(l.quantity));
  const inspecting = selected?.stage === "inspection" && inspectionOwner && !own;
  const canEditLines = (selected?.stage === "picking" && own) || inspecting;
  const checkedCount = selected?.items.filter(l => checks[l.id]?.checked).length || 0;
  const updateCheck = (id, values) => setChecks(map => ({ ...map, [id]: { ...map[id], ...values } }));
  const current = (data?.orders || []).find(
    (o) => Number(o.order_id) === Number(selected?.order_id),
  );
  const stale =
    selected && current && Number(current.version) !== Number(selected.version);
  const shift = data?.shift,
    offset = serverOffset;
  const seconds = (o) =>
    Math.max(
      0,
      Math.ceil((Date.parse(o.ack_deadline + "Z") - clock - offset) / 1000),
    );
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Warehouse operations"
        title={manager ? "Picking & inspection" : "Your picking workspace"}
        description="Assigned picking, independent inspection and packaging. Orders wait in the shared queue when all eligible pickers are busy."
        actions={
          <button
            className="btn"
            disabled={busy || !!pending}
            onClick={() => load()}
          >
            Refresh workflow
          </button>
        }
      />
      <ToolError message={error} />
      {notice && (
        <div className="tool-note" role="status">
          {notice}
          {manager && handoverOrder && <p>Next: verify the customer code after the goods have been handed over. <Link to={'/sales?tool=orders&orderId=ORD-'+handoverOrder}>Open order #{handoverOrder} for handover</Link></p>}
        </div>
      )}
      {pending && !busy && (
        <div className="tool-note">
          This action has an uncertain outcome. Its original request is
          retained.
          <button className="btn" onClick={() => save(pending)}>
            Retry original action
          </button>
        </div>
      )}
      {loading && !data ? (
        <ToolLoading />
      ) : (
        data && (
          <>
            <>{manager && <details className="tool-note"><summary>Assignment rules and supervisor guidance</summary>{data.rules}</details>}</>
            {!manager && (
              <section className="picking-shift">
                <div>
                  <strong>
                    {!shift
                      ? "You are off duty"
                      : Number(shift.available)
                        ? "Available for work"
                        : "Availability paused"}
                  </strong>
                  <p>
                    Mark yourself ready only when you can acknowledge work
                    within two minutes. Breaks preserve shift workload history.
                  </p>

                </div>
                <div className="tool-actions">
                  {!shift ? (
                    <button
                      className="btn btn-primary"
                      disabled={busy || !!pending}
                      onClick={() =>
                        save({ action: "availability", mode: "start" })
                      }
                    >
                      Start shift & become available
                    </button>
                  ) : (
                    <>
                      <button
                        className="btn"
                        disabled={busy || !!pending}
                        onClick={() =>
                          save({
                            action: "availability",
                            mode: Number(shift.available) ? "pause" : "resume",
                          })
                        }
                      >
                        {Number(shift.available)
                          ? "Take a break"
                          : "Become available"}
                      </button>
                      <button
                        className="btn"
                        disabled={busy || !!pending}
                        onClick={() =>
                          save({ action: "availability", mode: "end" })
                        }
                      >
                        End shift
                      </button>
                    </>
                  )}
                </div>
              </section>
            )}
            <Field label="Workflow stage">
              <select
                value={stage}
                onChange={(e) => {
                  setStage(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All active stages</option>
                {Object.entries(labels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <div className="picking-counts">
              {data.counts
                .filter((c) => !["closed", "dispatched"].includes(c.stage))
                .map((c) => (
                  <span key={c.stage}>
                    <strong>{c.count}</strong> {labels[c.stage] || c.stage}
                  </span>
                ))}
            </div>
            <p className="media-hint">
              Showing up to 100 active workflow orders. Snapshot {data.as_of}.
              Assignment and timeout decisions are made by the server worker.
              Last queue reconciliation:{" "}
              {data.queue_last_run_at || "Not yet recorded"} UTC.
            </p>
            {!data.orders.length ? (
              <ToolEmpty title="No work in your view">
                Available pickers receive assignments automatically. Independent
                inspections appear when another picker submits their work.
              </ToolEmpty>
            ) : (
              <div className="picking-grid">
                {data.orders.map((o) => (
                  <article className="picking-order-card" key={o.order_id}>
                    <div className="tool-actions">
                      <strong>Order #{o.order_id}</strong>
                      <Badge>{labels[o.stage] || o.stage}</Badge>
                    </div>
                    <p>
                      {o.items.length} product lines ·{" "}
                      {o.delivery_method === "pickup"
                        ? "Customer pickup"
                        : "Delivery"}
                    </p>
                    <small>
                      Picker: {o.picker_name || "Unassigned"}
                      {o.inspector_name
                        ? " · Inspector: " + o.inspector_name
                        : ""}
                    </small>
                    {o.stage === "offered" &&
                      Number(o.picker_id) === Number(user.id) && (
                        <p className="picking-deadline" role="timer">
                          {seconds(o) > 0
                            ? "Acknowledge within " + seconds(o) + " seconds"
                            : "Acknowledgement expired; awaiting queue reconciliation"}
                        </p>
                      )}
                    <button
                      className="btn"
                      disabled={busy || !!pending}
                      onClick={() => open(o)}
                    >
                      Open order #{o.order_id}
                    </button>
                  </article>
                ))}
              </div>
            )}
            <Pagination
              page={page}
              total={data.total ?? data.orders.length}
              pageSize={100}
              onChange={setPage}
            />
            {manager && data.incidents.length > 0 && (
              <section className="tool-panel tool-compose">
                <h3>Inspection findings awaiting attribution</h3>
                <p>
                  Investigate the finding before confirming a picker failure.
                  Stock exceptions and mistakes outside picking should be
                  dismissed with a reason.
                </p>
                {data.incidents.map((i) => (
                  <div className="picking-finding" key={i.id}>
                    <div>
                      <strong>
                        Order #{i.order_id} · line {i.line_id}
                      </strong>
                      <p>
                        {i.picker_name} · {i.kind.replaceAll("_", " ")}
                      </p>
                      <small>{findingSummary(i.details)}</small>
                    </div>
                    <button
                      className="btn"
                      disabled={busy || !!pending}
                      onClick={() => {
                        setIncident(i);
                        setReason("");
                        setReviewed(false);
                        setConfirmed(false);
                      }}
                    >
                      Review attribution
                    </button>
                  </div>
                ))}
              </section>
            )}
          </>
        )
      )}
      {manager && data?.shortage_refunds?.length>0 && <section className="tool-panel"><h3>Missing-item refunds to process</h3>{data.shortage_refunds.map(s=><div className="tool-actions" key={s.id}><span>Order #{s.order_id} · {s.quantity} unavailable · GH₵ {(s.credit_cents/100).toFixed(2)}</span><button className="btn" onClick={()=>setRefundOrder(s.order_id)}>Review refund</button></div>)}</section>}
      {manager && data?.customer_outreach?.length>0 && <section className="tool-panel"><h3>Customer shortage outreach</h3><p>Queued or provider-accepted messages do not establish that the customer has read them. Follow up when channels are unavailable or a decision remains unanswered.</p>{data.customer_outreach.map((o,i)=><p key={i}>Order #{o.order_id} · {o.channel} · {o.stage}: {o.queue_status||o.status}{o.attempts?' · attempts '+o.attempts:''}</p>)}</section>}
      {manager && data?.late_topups?.length>0 && <section className="tool-panel"><h3>Late top-up payments need refund review</h3>{data.late_topups.map(t=><p key={t.reference}>{t.reference} · GH₵ {(t.amount_cents/100).toFixed(2)}. Verify the provider record before refunding this separate payment.</p>)}</section>}
      {refundOrder && <RefundEditor orderId={refundOrder} onClose={()=>setRefundOrder(null)} onSaved={()=>{setRefundOrder(null);load(true);}}/>}
      {manager && (
        <button
          className="btn"
          disabled={busy || !!pending}
          onClick={() => {
            setCustomerFinding({
              order_id: "",
              line_id: "",
              kind: "missing_item",
            });
            setReason("");
            setReviewed(false);
          }}
        >
          Record customer-reported picking issue
        </button>
      )}
      {customerFinding && (
        <ToolDialog
          title="Record a customer finding for investigation"
          busy={busy || !!pending}
          onClose={() => !pending && setCustomerFinding(null)}
          footer={
            <button
              className="btn btn-primary"
              disabled={
                busy ||
                !!pending ||
                !reviewed ||
                reason.trim().length < 8 ||
                !customerFinding.order_id ||
                !customerFinding.line_id
              }
              onClick={() =>
                save({
                  action: "report_customer_incident",
                  ...customerFinding,
                  reason,
                  reviewed,
                })
              }
            >
              Record finding for attribution review
            </button>
          }
        >
          <ToolError message={error} />
          <p>
            A complaint does not automatically count against the picker. Verify
            the delivery/packing evidence and review responsibility separately.
          </p>
          <Field label="Dispatched order ID">
            <input
              type="number"
              min="1"
              value={customerFinding.order_id}
              onChange={(e) =>
                setCustomerFinding((f) => ({ ...f, order_id: e.target.value }))
              }
            />
          </Field>
          <Field label="Ordered line ID">
            <input
              type="number"
              min="1"
              value={customerFinding.line_id}
              onChange={(e) =>
                setCustomerFinding((f) => ({ ...f, line_id: e.target.value }))
              }
            />
          </Field>
          <Field label="Reported issue">
            <select
              value={customerFinding.kind}
              onChange={(e) =>
                setCustomerFinding((f) => ({ ...f, kind: e.target.value }))
              }
            >
              <option value="missing_item">Missing item or quantity</option>
              <option value="wrong_item">Wrong product or variant</option>
            </select>
          </Field>
          <Field label="Evidence and customer finding">
            <textarea
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <label className="tool-check">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            I reviewed this finding before recording it.
          </label>
          {pending && !busy && (
            <button className="btn" onClick={() => save(pending)}>
              Retry original action
            </button>
          )}
        </ToolDialog>
      )}
      {selected && (
        <ToolDialog
          title={"Order #" + selected.order_id + " · " + labels[selected.stage]}
          wide
          busy={busy || !!pending}
          onClose={() => !pending && setSelected(null)}
          footer={
            <div className="picking-inspection-footer">
            {inspecting && <button
              className="btn btn-primary"
              disabled={busy || !!pending || stale || !allChecked || !reviewed}
              onClick={() => orderAction("inspect", { lines: linePayload, reason, reviewed })}
            >Finish inspection</button>}
            {selected.stage === 'packaging' && inspectionOwner && <button
              className="btn btn-primary"
              disabled={busy || !!pending || stale || !reviewed}
              onClick={() => orderAction('pack', { reviewed })}
            >Confirm securely packaged</button>}
            {selected.stage === 'ready' && manager && <button
              className="btn btn-primary"
              disabled={busy || !!pending || stale || !reviewed}
              onClick={() => orderAction('dispatch', { reviewed })}
            >{selected.delivery_method === 'pickup' ? 'Release for customer pickup' : 'Dispatch packaged order'}</button>}
            <button
              className="btn"
              disabled={busy || !!pending}
              onClick={() => setSelected(null)}
            >
              Close order
            </button>
            </div>
          }
        >
          <ToolError message={error} />
          {stale && (
            <div className="tool-note">
              This order changed. Your entered checks are retained for
              reference. Close and reopen the order to review its current state.
            </div>
          )}
          {pending && !busy && (
            <button className="btn" onClick={() => save(pending)}>
              Retry original action
            </button>
          )}
          <div className="tool-note">
            Picker: {selected.picker_name || "Unassigned"}. Inspector:{" "}
            {selected.inspector_name || "Not claimed"}. Picking and inspection
            must be performed by different people.
          </div>
          {selected.stage === 'inspection' && <section className="picking-inspection-guide">
            <h3>{inspecting ? 'Check the order before packaging' : 'Independent inspection'}</h3>
            <p>{inspecting ? 'Check the product, variant, quantity and visible condition for each item. Report a problem only when something is wrong.' : own ? 'Another worker must inspect the order you picked.' : 'Start inspection to check each item and confirm the quality check.'}</p>
            {inspecting && <strong role="status">{checkedCount} of {selected.items.length} items checked</strong>}
          </section>}
          {['packaging','ready'].includes(selected.stage) && <section className="picking-inspection-guide">
            <h3>{selected.stage === 'packaging' ? 'Next: package the inspected items' : selected.delivery_method === 'pickup' ? 'Next: release for customer collection' : 'Next: dispatch the packaged order'}</h3>
            <p>{selected.stage === 'packaging' ? inspectionOwner ? 'Securely package every inspected item. Confirm packaging below, then use Confirm securely packaged.' : 'The assigned inspector must finish packaging before a manager can release this order.' : manager ? 'Confirm the package is ready, then release it below. This updates the customer timeline; it does not mark the order delivered.' : 'Packaging is complete. A manager will release this order for collection or delivery.'}</p>
          </section>}
          {selected.customer_timeline?.steps && <details className="picking-history">
            <summary>Customer timeline</summary>
            <p>{selected.customer_timeline.message}</p>
            <ol className="picking-timeline">{selected.customer_timeline.steps.map(step=><li key={step.key} aria-current={step.state==='current'?'step':undefined}><strong>{step.label}</strong> · {step.state==='current'?'Current':step.state==='complete'?'Done':'Next'}{step.date?' · '+step.date+' GMT':''}</li>)}</ol>
          </details>}
          <div className="picking-checks">
            {selected.items.map(l => <div className="picking-check-line" key={l.id}>
              <div>
                {l.image_url && <img src={formatImageUrl(l.image_url)} alt="" style={{width:64,height:64,objectFit:'contain'}}/>}
                <strong>{l.name || 'Product #'+l.product_id}</strong>
                <small>{l.variant_sku || l.product_code || ''}{l.selected_color?' · '+l.selected_color:''}</small>
                <small>Ordered: {l.quantity} · Shelf: {[l.aisle,l.rack,l.bin].filter(Boolean).join(' / ')||'Unassigned'}</small>
                {selected.stage==='inspection' && Number(l.reported_missing)>0 && <p>Picker reported {l.reported_missing} missing. Verify the shortage before contacting the customer.</p>}
              </div>
              {canEditLines && <div className="picking-line-controls">
                <label className="tool-check"><input type="checkbox" disabled={busy||!!pending||stale} checked={checks[l.id]?.checked||false} onChange={e=>updateCheck(l.id,{checked:e.target.checked})}/>Item checked: {l.name}</label>
                {inspecting && <button type="button" className="btn picking-problem-toggle" aria-expanded={!!checks[l.id]?.issuesOpen} aria-controls={'inspection-problem-'+l.id} disabled={busy||!!pending||stale} onClick={()=>updateCheck(l.id,{issuesOpen:!checks[l.id]?.issuesOpen})}>{checks[l.id]?.issuesOpen?'Hide problem details':'Report a problem'}</button>}
                {(!inspecting || checks[l.id]?.issuesOpen) && <div id={'inspection-problem-'+l.id} className={inspecting?'picking-problem-fields':undefined}>
                  <Field label={'Missing quantity for line '+l.id}><input type="number" min="0" max={l.quantity} step="1" disabled={busy||!!pending||stale} value={checks[l.id]?.missing??0} onChange={e=>updateCheck(l.id,{missing:e.target.value,confirmed_missing:false})}/></Field>
                  <small>Quantity {inspecting?'present':'picked'}: {Math.max(0,Number(l.quantity)-Number(checks[l.id]?.missing||0))}</small>
                  {inspecting && <>
                    <label className="tool-check"><input type="checkbox" checked={checks[l.id]?.wrong_item||false} disabled={busy||!!pending||stale} onChange={e=>updateCheck(l.id,{wrong_item:e.target.checked,confirmed_missing:false})}/>Wrong product or variant</label>
                    <label className="tool-check"><input type="checkbox" checked={checks[l.id]?.condition_issue||false} disabled={busy||!!pending||stale} onChange={e=>updateCheck(l.id,{condition_issue:e.target.checked,confirmed_missing:false})}/>Damaged or unacceptable condition</label>
                  </>}
                </div>}
                {inspecting && Number(checks[l.id]?.missing)>0 && <div className="tool-note">
                  <p>{checks[l.id].missing} missing out of {l.quantity} ordered.</p>
                  {Number(checks[l.id]?.missing)===Number(l.reported_missing) && !checks[l.id]?.wrong_item && !checks[l.id]?.condition_issue ? <label className="tool-check"><input type="checkbox" disabled={busy||!!pending||stale} checked={checks[l.id]?.confirmed_missing||false} onChange={e=>updateCheck(l.id,{confirmed_missing:e.target.checked})}/>I verified this reported shortage is genuine</label> : <small>This finding will go back for correction. Only a verified picker-reported shortage can be sent to the customer.</small>}
                </div>}
                {inspecting && (checks[l.id]?.wrong_item || checks[l.id]?.condition_issue) && <small>A problem is recorded. This order will need correction.</small>}
              </div>}
            </div>)}
          </div>
          {manager && !own && !inspectionOwner && ((selected.stage === 'inspection' && !!selected.inspector_id) || ['packaging','ready'].includes(selected.stage)) && <details className="picking-optional-note">
            <summary>Supervisor handover</summary>
            <p>Taking over checked work requires a reason and a fresh independent inspection.</p>
            <Field label="Inspector handover reason"><textarea value={reason} maxLength={1000} disabled={busy || !!pending || stale} onChange={e=>setReason(e.target.value)}/></Field>
          </details>}
          <div className="tool-actions">
            {selected.stage === "offered" && own && (
              <button
                className="btn btn-primary"
                disabled={busy || !!pending || stale || seconds(selected) === 0}
                onClick={() => orderAction("accept")}
              >
                Accept assigned work
              </button>
            )}
            {selected.stage === "picking" && own && (
              <>
                <button
                  className="btn btn-primary"
                  disabled={busy || !!pending || stale || !allChecked}
                  onClick={() => orderAction("submit", { lines: linePayload })}
                >
                  Finish picking
                </button>

              </>
            )}
            {selected.stage === "inspection" && !own && !inspectionOwner && (
              <button
                className="btn btn-primary"
                disabled={
                  busy ||
                  !!pending ||
                  stale ||
                  (!!selected.inspector_id && !manager)
                }
                onClick={() => orderAction("claim_inspection", { reason })}
              >
                {selected.inspector_id
                  ? "Review inspector takeover"
                  : "Start inspection"}
              </button>
            )}
          </div>
          {((selected.stage === "inspection" && inspectionOwner) ||
            (selected.stage === "packaging" && inspectionOwner) ||
            (manager && !['inspection','packaging'].includes(selected.stage))) && (
            <div className="tool-account-review">
              <details className="picking-optional-note">
                <summary>{inspecting ? 'Add an inspection note (optional)' : 'Action note / supervisor reason'}</summary>
              <Field label="Inspection note (optional for routine checks)">
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={1000}
                  disabled={busy || !!pending || stale}
                />
              </Field>
              </details>
              <label className="tool-check">
                <input
                  type="checkbox"
                  checked={reviewed}
                  disabled={busy || !!pending || stale}
                  onChange={(e) => setReviewed(e.target.checked)}
                />
                {inspecting ? 'Quality check complete: correct items, quantities and condition, with any problems recorded.' : selected.stage === 'packaging' ? 'I have securely packaged all inspected items.' : selected.stage === 'ready' ? 'I checked this order is packed and ready for release.' : 'I checked the contents, quantities and condition for this action.'}
              </label>
              {inspecting && <p className="media-hint">{!allChecked ? 'Check each item above to continue.' : !reviewed ? 'Confirm the quality check, then finish inspection.' : 'Ready to finish. Recorded problems will be sent for correction or customer resolution.'}</p>}
              <div className="tool-actions">
              </div>
              {manager &&
                [
                  "queued",
                  "offered",
                  "picking",
                  "stock_hold",
                  "correction_wait",
                ].includes(selected.stage) && (
                  <>
                    <Field label="Reassign to an available idle picker">
                      <select
                        value={target}
                        disabled={busy || !!pending || stale}
                        onChange={(e) => setTarget(e.target.value)}
                      >
                        <option value="">Choose picker</option>
                        {data?.pickers
                          .filter((p) => Number(p.available))
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </select>
                    </Field>
                    <button
                      className="btn"
                      disabled={
                        busy ||
                        !!pending ||
                        stale ||
                        !target ||
                        !reviewed ||
                        reason.trim().length < 8
                      }
                      onClick={() =>
                        orderAction("reassign", {
                          picker_id: target,
                          reason,
                          reviewed,
                        })
                      }
                    >
                      Save reviewed reassignment
                    </button>
                  </>
                )}
            </div>
          )}
          {manager &&
            !own &&
            ["packaging", "ready"].includes(selected.stage) && (
              <div className="tool-note">
                <p>
                  Changed contents or an inspector handover require a fresh
                  independent inspection.
                </p>
                <button
                  className="btn"
                  disabled={
                    busy || !!pending || stale || reason.trim().length < 8
                  }
                  onClick={() => orderAction("claim_inspection", { reason })}
                >
                  Reopen and claim inspection
                </button>
              </div>
            )}
          {manager && <details className="picking-history">
            <summary>Assignment history and decision reasons</summary>
            {selected.assignment_history.map((a) => (
              <p key={a.id}>
                {a.assigned_at} UTC · {a.kind} · {a.outcome}
                <br />
                {a.reason}
              </p>
            ))}
          </details>}
        </ToolDialog>
      )}
      {incident && (
        <ToolDialog
          title="Review picker failure attribution"
          busy={busy || !!pending}
          onClose={() => !pending && setIncident(null)}
          footer={
            <>
              <button
                className="btn"
                disabled={busy || !!pending}
                onClick={() => setIncident(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={
                  busy || !!pending || !reviewed || reason.trim().length < 8
                }
                onClick={() =>
                  save({
                    action: "review_incident",
                    incident_id: incident.id,
                    reason,
                    reviewed,
                    confirmed,
                  })
                }
              >
                Save reviewed attribution
              </button>
            </>
          }
        >
          <ToolError message={error} />
          <p>{findingSummary(incident.details)}</p>
          <Field label="Attribution decision">
            <select
              value={confirmed ? "confirm" : "dismiss"}
              disabled={busy || !!pending}
              onChange={(e) => setConfirmed(e.target.value === "confirm")}
            >
              <option value="dismiss">
                Dismiss — not attributable to this picker
              </option>
              <option value="confirm">Confirm — verified picker error</option>
            </select>
          </Field>
          <Field label="Evidence and review reason">
            <textarea
              value={reason}
              maxLength={1000}
              disabled={busy || !!pending}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <label className="tool-check">
            <input
              type="checkbox"
              checked={reviewed}
              disabled={busy || !!pending}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            I reviewed the evidence and picker responsibility.
          </label>
          {pending && !busy && (
            <button className="btn" onClick={() => save(pending)}>
              Retry original action
            </button>
          )}
        </ToolDialog>
      )}
    </div>
  );
}
