import React, { useState, useEffect, useRef } from 'react';
import {
  Search, Plus, Minus, Trash2,
  Banknote, Package, Zap,
  X, Pause, Play, Keyboard, CircleDollarSign,
  CheckCircle2, Printer, Mail, UserRound, Percent, WalletCards, ShieldCheck, MoreHorizontal,
  Barcode, RotateCcw, Loader, CreditCard, SkipForward,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import POSReceipt from '../components/POSReceipt';

import { API_BASE_URL, formatImageUrl, fetchPosReturnOrder, processPosReturn, issueRefund, fetchBatch, posCheckout, posEmailReceipt, fetchOrders, posShift } from '../services/api';

export default function POSInterface() {
  const { addToast } = useNotifications();
  const [products, setProducts] = useState([]);
  const [filteredProducts, setFilteredProducts] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [customerEmail, setCustomerEmail] = useState('');
  const [showSuccess, setShowSuccess] = useState(false);
  const [notes, setNotes] = useState('');
  const [lastOrderId, setLastOrderId] = useState(null);
  const [lastTransaction, setLastTransaction] = useState(null);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [cashReceived, setCashReceived] = useState('');
  const [showHeldSales, setShowHeldSales] = useState(false);
  const [heldSales, setHeldSales] = useState(() => {
    try { return JSON.parse(localStorage.getItem('ehub_held_pos_sales') || '[]'); } catch { return []; }
  });
  const [selectedCartId, setSelectedCartId] = useState(null);
  const [showRecentSales, setShowRecentSales] = useState(false);
  const [recentSales, setRecentSales] = useState([]);
  const [recentSalesLoading, setRecentSalesLoading] = useState(false);
  const [showShiftPanel, setShowShiftPanel] = useState(false);
  const [shift, setShift] = useState(() => { try { return JSON.parse(localStorage.getItem('ehub_pos_shift') || 'null'); } catch { return null; } });
  const [openingCash, setOpeningCash] = useState('');
  const [closingCash, setClosingCash] = useState('');
  const searchInputRef = useRef(null);

  const [shiftSummary, setShiftSummary] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerQuery, setCustomerQuery] = useState('');
  const [discountType, setDiscountType] = useState('amount');
  const [discountValue, setDiscountValue] = useState('');
  const [showOpsPanel, setShowOpsPanel] = useState(false);
  const [cashMovementType, setCashMovementType] = useState('in');
  const [cashMovementAmount, setCashMovementAmount] = useState('');
  const [cashMovementReason, setCashMovementReason] = useState('');
  const [opsLoading, setOpsLoading] = useState(false);
  const saveShift = (next) => { setShift(next); localStorage.setItem('ehub_pos_shift', JSON.stringify(next || null)); };
  const refreshShift = async () => {
    try { const r = await posShift({ action: 'status' }); if (r?.success) { saveShift(r.shift); setShiftSummary(r.summary); } } catch { /* Preserve the current view when optional background data is unavailable. */ }
  };
  useEffect(() => { refreshShift(); }, []);
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`${API_BASE_URL}/admin_customers.php?_t=${Date.now()}`, { headers: { 'Content-Type': 'application/json' } });
        if (r.ok) { const j = await r.json(); if (j?.success && Array.isArray(j.data)) setCustomers(j.data.filter(c => c.role === 'customer')); }
      } catch { /* Preserve the current view when optional background data is unavailable. */ }
    })();
  }, []);
  const openShift = async () => {
    const amount = Number(openingCash || 0);
    try { const r = await posShift({ action:'open', opening_cash: amount }); if (!r?.success) throw new Error(r?.message || 'Could not open shift'); await refreshShift(); setOpeningCash(''); addToast('Cash session opened.', 'success'); } catch(e) { addToast(e.message || 'Could not open cash session.', 'error'); }
  };
  const closeShift = async () => {
    const amount = Number(closingCash || 0);
    try { const r = await posShift({ action:'close', closing_cash: amount }); if (!r?.success) throw new Error(r?.message || 'Could not close shift'); await refreshShift(); setClosingCash(''); addToast('Cash session closed.', 'success'); } catch(e) { addToast(e.message || 'Could not close cash session.', 'error'); }
  };
  const clearShift = () => { localStorage.removeItem('ehub_pos_shift'); setShift(null); setShiftSummary(null); };

  const loadRecentSales = async () => {
    setRecentSalesLoading(true);
    try {
      const orders = await fetchOrders();
      const list = Array.isArray(orders) ? orders : [];
      setRecentSales(list.filter(o => String(o.id || '').toUpperCase().startsWith('ORD-')).slice(0, 12));
    } catch {
      addToast('Could not load recent sales.', 'error');
    } finally {
      setRecentSalesLoading(false);
    }
  };

  const [posMode, setPosMode] = useState('sale');
  const [returnOrderInput, setReturnOrderInput] = useState('');
  const [returnLookupLoading, setReturnLookupLoading] = useState(false);
  const [returnOrderData, setReturnOrderData] = useState(null);
  const [returnQtyByProduct, setReturnQtyByProduct] = useState({});
  const [returnReason, setReturnReason] = useState('');
  const [returnProcessing, setReturnProcessing] = useState(false);

  // Refund step — shown after a return is confirmed
  const [refundStep, setRefundStep] = useState(false); // true = show refund panel
  const [refundOrderId, setRefundOrderId] = useState(null);
  const [refundReturnId, setRefundReturnId] = useState(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [refundNote, setRefundNote] = useState('');
  const [refundProcessing, setRefundProcessing] = useState(false);

  const [isSearchFocused, setIsSearchFocused] = useState(false);

  const addCashMovement = async () => {
    const amount = Number(cashMovementAmount || 0);
    if (!shift?.id || amount <= 0) { addToast('Open a cash session and enter a valid amount.', 'error'); return; }
    setOpsLoading(true);
    try {
      const r = await fetch(`${API_BASE_URL}/pos_ledger.php`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ action:'cash_movement', shift_id:shift.id, movement_type:cashMovementType, amount, reason:cashMovementReason || 'POS cash adjustment' }) });
      const j = await r.json(); if (!r.ok || !j.success) throw new Error(j.message || 'Could not record cash movement');
      setCashMovementAmount(''); setCashMovementReason(''); await refreshShift(); addToast('Cash movement recorded.', 'success');
    } catch(e) { addToast(e.message || 'Could not record cash movement.', 'error'); } finally { setOpsLoading(false); }
  };

  const voidRecentSale = async (orderId) => {
    if (!window.confirm(`Void ${orderId}? The sale will be cancelled and stock restored.`)) return;
    setOpsLoading(true);
    try {
      const r = await fetch(`${API_BASE_URL}/pos_void.php`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ order_id:String(orderId).replace(/^ORD-/i,'') }) });
      const j = await r.json(); if (!r.ok || !j.success) throw new Error(j.message || 'Could not void sale');
      addToast('Sale voided successfully.', 'success'); await loadRecentSales(); await refreshShift(); fetchProducts();
    } catch(e) { addToast(e.message || 'Could not void sale.', 'error'); } finally { setOpsLoading(false); }
  };

  const holdCurrentSale = () => {
    if (cart.length === 0) { addToast('Add at least one item before holding a sale.', 'error'); return; }
    const held = {
      id: Date.now(),
      createdAt: new Date().toISOString(),
      cart: [...cart],
      paymentMethod,
      customerEmail,
      customer: selectedCustomer,
      discountType,
      discountValue,
      notes,
    };
    const next = [held, ...heldSales].slice(0, 20);
    setHeldSales(next);
    localStorage.setItem('ehub_held_pos_sales', JSON.stringify(next));
    setCart([]); setCustomerEmail(''); setNotes(''); setCashReceived(''); setSelectedCartId(null);
    addToast('Sale held. You can resume it anytime.', 'success');
  };

  const resumeHeldSale = (sale) => {
    if (cart.length > 0 && !window.confirm('Resume this sale and replace the current cart?')) return;
    setCart(sale.cart || []);
    setPaymentMethod(sale.paymentMethod || 'cash');
    setCustomerEmail(sale.customerEmail || '');
    setSelectedCustomer(sale.customer || null);
    setDiscountType(sale.discountType || 'amount');
    setDiscountValue(sale.discountValue || '');
    setNotes(sale.notes || '');
    const next = heldSales.filter(s => s.id !== sale.id);
    setHeldSales(next);
    localStorage.setItem('ehub_held_pos_sales', JSON.stringify(next));
    setShowHeldSales(false);
    addToast('Held sale resumed.', 'success');
    setTimeout(() => searchInputRef.current?.focus(), 0);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (showPaymentModal || showSuccess || refundStep || posMode !== 'sale') return;
      const target = e.target;
      if (target && ['INPUT','TEXTAREA','SELECT'].includes(target.tagName)) return;
      if (e.key === 'F2') { e.preventDefault(); searchInputRef.current?.focus(); }
      if (e.key === 'F4') { e.preventDefault(); holdCurrentSale(); }
      if (e.key === 'F8') { e.preventDefault(); if (cart.length) setShowPaymentModal(true); }
      if (e.key === 'F6') { e.preventDefault(); setShowShiftPanel(true); }
      if (e.key === 'Escape' && showPaymentModal) { e.preventDefault(); setShowPaymentModal(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cart, showPaymentModal, showSuccess, refundStep, posMode, heldSales]);

  // --- Phase 2: Offline Mode Queue ---
  const [offlineOrders, setOfflineOrders] = useState(() => {
    const stored = localStorage.getItem('ehub_offline_orders');
    return stored ? JSON.parse(stored) : [];
  });

  const syncOfflineOrders = async () => {
    const currentOfflineOrders = JSON.parse(localStorage.getItem('ehub_offline_orders') || '[]');
    if (currentOfflineOrders.length === 0) return;
    let remaining = [...currentOfflineOrders];
    let syncedCount = 0;
    
    for (const order of currentOfflineOrders) {
      try {
        const result = await posCheckout(order.payload);
        if (result.success) {
          remaining = remaining.filter(o => o.id !== order.id);
          syncedCount++;
        }
      } catch (err) {
        break; // Stop if network is still down
      }
    }
    
    setOfflineOrders(remaining);
    localStorage.setItem('ehub_offline_orders', JSON.stringify(remaining));
    if (syncedCount > 0) {
      addToast(`Successfully synced ${syncedCount} offline orders.`, 'success');
      fetchProducts();
    }
  };

  useEffect(() => {
    window.addEventListener('online', syncOfflineOrders);
    return () => window.removeEventListener('online', syncOfflineOrders);
  }, []);

  // --- Phase 2: Global Barcode Listener ---
  const productsRef = useRef(products);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  useEffect(() => {
    let barcodeString = '';
    let barcodeTimeout = null;

    const handleKeyDown = (e) => {
      // Don't intercept if user is typing in a field, or dialog is open
      if (isSearchFocused || posMode !== 'sale' || showSuccess || refundStep || returnOrderData) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      
      if (e.key === 'Enter' && barcodeString.length > 2) {
        const query = barcodeString.toLowerCase();
        barcodeString = '';
        const exactMatch = productsRef.current.find(p => p.product_code?.toLowerCase() === query);
        if (exactMatch) {
          setCart(prev => {
             const existing = prev.find(item => item.id === exactMatch.id);
             if (existing) {
               if (existing.quantity >= exactMatch.stock_quantity) {
                 addToast('Limited availability', 'warning');
                 return prev;
               }
               addToast(`Added ${exactMatch.name}`, 'success');
               return prev.map(item => item.id === exactMatch.id ? { ...item, quantity: item.quantity + 1 } : item);
             }
             addToast(`Added ${exactMatch.name}`, 'success');
             return [{ ...exactMatch, quantity: 1 }, ...prev];
          });
        }
        return;
      }

      if (e.key.length === 1) {
        barcodeString += e.key;
        clearTimeout(barcodeTimeout);
        barcodeTimeout = setTimeout(() => { barcodeString = ''; }, 50); // fast scanner typing
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      clearTimeout(barcodeTimeout);
    };
  }, [isSearchFocused, posMode, showSuccess, refundStep, returnOrderData, addToast]);

  useEffect(() => {
    fetchProducts();
  }, []);

  useEffect(() => {
    if (posMode === 'return') {
      setFilteredProducts([]);
      return;
    }
    if (searchQuery.trim() === '') {
      setFilteredProducts([]);
      return;
    }
    const query = searchQuery.toLowerCase();
    const matches = products.filter(p => 
      (p.name || '').toLowerCase().includes(query) || 
      (p.product_code || '').toLowerCase().includes(query)
    );
    setFilteredProducts(matches);

    // Exact match auto-add (for barcode scanners)
    const exactMatch = products.find(p => 
      p.product_code?.toLowerCase() === searchQuery.trim().toLowerCase()
    );
    if (exactMatch) {
      addToCart(exactMatch);
      setSearchQuery('');
      addToast(`Added ${exactMatch.name}`, 'success');
    }
  }, [searchQuery, products, posMode]);

  const handleLookupReturnOrder = async (e) => {
    e?.preventDefault();
    const raw = String(returnOrderInput || '').trim();
    if (!raw) {
      addToast('Enter an order number (e.g. ORD-42 or 42)', 'error');
      return;
    }
    setReturnLookupLoading(true);
    setReturnOrderData(null);
    setReturnQtyByProduct({});
    try {
      const res = await fetchPosReturnOrder(raw);
      if (res.success && res.items) {
        setReturnOrderData(res);
        const init = {};
        res.items.forEach((row) => {
          init[row.product_id] = 0;
        });
        setReturnQtyByProduct(init);
        addToast(`Loaded ${res.order?.display_id || 'order'} — ${res.order?.hours_remaining_return?.toFixed?.(1) ?? '?'}h left in return window`, 'success');
      } else {
        addToast(res.message || 'Could not load order', 'error');
      }
    } catch {
      addToast('Lookup failed', 'error');
    } finally {
      setReturnLookupLoading(false);
    }
  };

  const handleProcessPosReturn = async () => {
    if (!returnOrderData?.order?.id) return;
    const items = [];
    Object.entries(returnQtyByProduct).forEach(([pid, q]) => {
      const n = parseInt(q, 10);
      if (n > 0) items.push({ product_id: parseInt(pid, 10), quantity: n });
    });
    if (items.length === 0) {
      addToast('Enter a return quantity for at least one line', 'error');
      return;
    }
    setReturnProcessing(true);
    try {
      const res = await processPosReturn({
        order_id: returnOrderData.order.id,
        items,
        reason: returnReason || 'POS return',
      });
      if (res.success) {
        addToast(`Return confirmed — ${res.units_returned} unit(s) restocked.`, 'success');
        // Pre-fill refund step with the value of returned items
        const returnedValue = returnOrderData.items.reduce((sum, row) => {
          const qty = parseInt(returnQtyByProduct[row.product_id] ?? 0, 10);
          return sum + qty * parseFloat(row.price_at_purchase ?? 0);
        }, 0);
        setRefundOrderId(returnOrderData.order.id);
        setRefundReturnId(null); // backend will link via order_id
        setRefundAmount(returnedValue.toFixed(2));
        setRefundMethod(
          returnOrderData.order?.payment_method === 'momo' ? 'paystack' : 'cash'
        );
        setRefundNote('');
        setRefundStep(true);
        // Reset return form
        setReturnOrderData(null);
        setReturnOrderInput('');
        setReturnQtyByProduct({});
        setReturnReason('');
        fetchProducts();
      } else {
        addToast(res.message || 'Return failed', 'error');
      }
    } catch {
      addToast('Return request failed', 'error');
    } finally {
      setReturnProcessing(false);
    }
  };

  const handleIssueRefund = async () => {
    const amt = parseFloat(refundAmount);
    if (!refundOrderId || isNaN(amt) || amt <= 0) {
      addToast('Enter a valid refund amount', 'error');
      return;
    }
    setRefundProcessing(true);
    try {
      const res = await issueRefund({
        order_id: refundOrderId,
        return_id: refundReturnId,
        amount: amt,
        method: refundMethod,
        note: refundNote || 'POS counter refund',
      });
      if (res.success) {
        addToast(`Refund of GH₵ ${amt.toFixed(2)} processed via ${refundMethod}.`, 'success');
      } else {
        addToast(res.message || 'Refund failed', 'error');
      }
    } catch {
      addToast('Refund request failed', 'error');
    } finally {
      setRefundProcessing(false);
      setRefundStep(false);
    }
  };

  const handleSkipRefund = () => {
    addToast('Refund skipped — return recorded.', 'info');
    setRefundStep(false);
  };

  const fetchProducts = async () => {
    try {
      const data = await fetchBatch(['products']);
      if (data.products) setProducts(data.products);
    } catch (error) {
      addToast('Inventory sync failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  const addToCart = (product) => {
    if (product.stock_quantity <= 0) {
      addToast(`${product.name} is out of stock!`, 'error');
      return;
    }
    setCart(prev => {
      const existing = prev.find(item => item.id === product.id);
      if (existing) {
        if (existing.quantity >= product.stock_quantity) {
          addToast('Limited availability', 'warning');
          return prev;
        }
        return prev.map(item => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item);
      }
      return [{ ...product, quantity: 1 }, ...prev];
    });
  };

  const updateQuantity = (id, delta) => {
    setCart(prev => prev.map(item => {
      if (item.id === id) {
        const newQty = Math.max(0, item.quantity + delta);
        if (newQty > item.stock_quantity) {
           addToast('Stock limit reached', 'warning');
           return item;
        }
        return { ...item, quantity: newQty };
      }
      return item;
    }).filter(item => item.quantity > 0));
  };

  const subtotal = cart.reduce((sum, item) => sum + (Number(item.price) * item.quantity), 0);
  const rawDiscount = discountType === 'percent' ? subtotal * Math.max(0, Math.min(100, Number(discountValue || 0))) / 100 : Math.max(0, Number(discountValue || 0));
  const discountAmount = Math.min(subtotal, rawDiscount);
  const total = Math.max(0, subtotal - discountAmount);
  const filteredCustomers = customers.filter(c => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return true;
    return [c.name, c.email, c.phone].some(v => String(v || '').toLowerCase().includes(q));
  }).slice(0, 8);

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    const idempotencyKey = (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
    setProcessing(true);
    try {
      const result = await posCheckout({
        items: cart.map(item => ({ id: item.id, quantity: item.quantity, price: item.price })),
        total_amount: total,
        subtotal_amount: subtotal,
        discount_amount: discountAmount,
        payment_method: paymentMethod,
        customer_email: selectedCustomer?.email || customerEmail,
        customer_id: selectedCustomer?.id || null,
        notes,
        shift_id: shift?.id || null,
        idempotency_key: idempotencyKey,
        cash_received: paymentMethod === 'cash' ? Number(cashReceived || total) : null
      });
      if (result.success) {
        setLastOrderId(result.order_id);
        setLastTransaction({
          cart: [...cart],
          total: total,
          subtotal,
          discountAmount,
          paymentMethod: paymentMethod,
          customerEmail: selectedCustomer?.email || customerEmail
        });
        setShowSuccess(true);
        setCart([]);
        setCustomerEmail('');
        setSelectedCustomer(null);
        setDiscountValue('');
        setNotes('');
        setCashReceived('');
        setShowPaymentModal(false);
        setSelectedCartId(null);
        fetchProducts();
      } else {
        addToast(result.message, 'error');
      }
    } catch (error) {
      // Offline fallback
      const offlineId = Date.now();
      const payload = {
        items: cart.map(item => ({ id: item.id, quantity: item.quantity, price: item.price })),
        total_amount: total,
        subtotal_amount: subtotal,
        discount_amount: discountAmount,
        payment_method: paymentMethod,
        customer_email: selectedCustomer?.email || customerEmail,
        customer_id: selectedCustomer?.id || null,
        notes,
        shift_id: shift?.id || null,
        idempotency_key: idempotencyKey,
        cash_received: paymentMethod === 'cash' ? Number(cashReceived || total) : null
      };
      const newOffline = [...offlineOrders, { id: offlineId, payload }];
      setOfflineOrders(newOffline);
      localStorage.setItem('ehub_offline_orders', JSON.stringify(newOffline));
      
      setLastOrderId('OFFLINE-' + offlineId);
      setLastTransaction({ cart: [...cart], total, subtotal, discountAmount, paymentMethod, customerEmail: selectedCustomer?.email || customerEmail, cashReceived: paymentMethod === 'cash' ? Number(cashReceived || total) : null });
      setShowSuccess(true);
      setCart([]);
      setCustomerEmail('');
      setSelectedCustomer(null);
      setDiscountValue('');
      setNotes('');
      addToast('Network error. Order saved offline.', 'warning');
    } finally {
      setProcessing(false);
    }
  };

  const handleEmailReceipt = async () => {
    let email = lastTransaction?.customerEmail || '';
    if (!email) {
      email = prompt("Enter customer's email address:");
      if (!email || !email.includes('@')) {
        if (email) addToast('Invalid email address provided', 'error');
        return;
      }
    }
    
    setSendingEmail(true);
    try {
      const result = await posEmailReceipt({
        order_id: lastOrderId,
        email: email
      });
      if (result.success) {
        addToast(`Receipt emailed to ${email} successfully!`, 'success');
      } else {
        addToast(result.error || 'Failed to email receipt', 'error');
      }
    } catch (err) {
      addToast('Network error while sending email', 'error');
    } finally {
      setSendingEmail(false);
    }
  };

  if (showSuccess) {
    return (
      <>
        <div className="card glass animate-fade-in pos-success-screen">
          <div className="pos-success-icon"><CheckCircle2 size={44} /></div>
          <div className="pos-eyebrow">SALE COMPLETE</div>
          <h1>Payment received</h1>
          <p className="pos-success-subtitle">{lastTransaction?.paymentMethod === 'cash' ? 'Cash sale recorded successfully.' : 'Mobile-money sale recorded successfully.'}</p>
          <div className="pos-success-summary">
            <div><span>Transaction</span><strong>{String(lastOrderId).startsWith('OFFLINE-') ? lastOrderId : `ORD-${lastOrderId}`}</strong></div>
            <div><span>Total</span><strong>GH₵ {Number(lastTransaction?.total || 0).toLocaleString(undefined,{minimumFractionDigits:2})}</strong></div>
            <div><span>Payment</span><strong>{lastTransaction?.paymentMethod === 'cash' ? 'Cash' : 'Mobile Money'}</strong></div>
            {lastTransaction?.paymentMethod === 'cash' && <div><span>Change</span><strong>GH₵ {Math.max(0, Number(lastTransaction?.cashReceived || 0) - Number(lastTransaction?.total || 0)).toLocaleString(undefined,{minimumFractionDigits:2})}</strong></div>}
          </div>
          {String(lastOrderId).startsWith('OFFLINE-') && <div className="pos-success-offline"><span>●</span><div><strong>Saved offline</strong><small>This sale will sync automatically when the connection returns.</small></div></div>}
          <div className="pos-success-actions">
              <button 
                className="btn btn-primary btn-compact pos-success-primary" 
                onClick={() => { setShowSuccess(false); setTimeout(() => searchInputRef.current?.focus(), 100); }}
              >
                NEW CUSTOMER <Plus size={16} />
              </button>
              <button 
                className="btn btn-secondary btn-compact pos-success-secondary" 
                onClick={() => window.print()}
              >
                <Printer size={16} /> PRINT
              </button>
              <button 
                className="btn btn-secondary btn-compact pos-success-secondary" 
                onClick={handleEmailReceipt} 
                disabled={sendingEmail}
              >
                <Mail size={16} /> {sendingEmail ? 'SENDING...' : 'EMAIL'}
              </button>
           </div>
        </div>
        
        {lastTransaction && (
           <POSReceipt 
              orderId={lastOrderId}
              cart={lastTransaction.cart}
              total={lastTransaction.total}
              paymentMethod={lastTransaction.paymentMethod}
           />
        )}
      </>
    );
  }

  return (
    <div className="animate-fade-in pos-main-container" style={{ display: 'flex', flexDirection: 'column', gap: '32px' }}>
      <header className="pos-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontSize: '32px', fontWeight: 800 }}>{posMode === 'sale' ? 'Active Checkout' : 'POS return'}</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            {posMode === 'sale'
              ? 'High-speed point of sale terminal for real-time transactions.'
              : 'In-store returns only — same POS receipt, within 48 hours of the sale. Stock is credited back when you confirm.'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
          {offlineOrders.length > 0 && (
            <button
               onClick={syncOfflineOrders}
               className="btn"
               style={{ background: 'var(--warning)', color: '#000', fontSize: '12px', padding: '8px 14px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '6px', border: 'none', fontWeight: 'bold' }}
            >
              <RotateCcw size={14} /> Sync {offlineOrders.length} Offline
            </button>
          )}
          <button
            type="button"
            className="pos-recent-sales-button"
            onClick={() => { setShowRecentSales(true); loadRecentSales(); }}
          >
            <RotateCcw size={14} /> Recent sales
          </button>
          <div style={{ display: 'flex', gap: '6px', background: 'var(--bg-surface)', padding: '4px', borderRadius: '12px', border: '1px solid var(--border-light)' }}>
            <button
              type="button"
              className={`btn ${posMode === 'sale' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ fontSize: '12px', padding: '8px 14px', borderRadius: '10px' }}
              onClick={() => { setPosMode('sale'); setReturnOrderData(null); }}
            >
              Sale
            </button>
            <button
              type="button"
              className={`btn ${posMode === 'return' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ fontSize: '12px', padding: '8px 14px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}
              onClick={() => {
                setPosMode('return');
                setReturnOrderData(null);
                setReturnQtyByProduct({});
                setSearchQuery('');
                setFilteredProducts([]);
              }}
            >
              <RotateCcw size={14} /> Return (48h)
            </button>
          </div>
           <div style={{ display: 'flex', gap: '12px', background: 'var(--bg-surface)', padding: '6px 12px', borderRadius: '12px', border: '1px solid var(--border-light)' }}>
              <div style={{ width: '8px', height: '8px', background: 'var(--success)', borderRadius: '50%' }}></div>
              <span style={{ fontSize: '11px', fontWeight: 800 }}>READY</span>
           </div>
        </div>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 400px', gap: '32px', alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', position: 'relative' }}>
          {posMode === 'return' ? (
            <div className="card glass" style={{ padding: '24px' }}>
              <h3 style={{ margin: '0 0 12px 0', fontSize: '16px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <RotateCcw size={18} /> Look up POS receipt
              </h3>
              <form onSubmit={handleLookupReturnOrder} style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}>
                <input
                  type="text"
                  placeholder="Order # e.g. ORD-128 or 128"
                  value={returnOrderInput}
                  onChange={(e) => setReturnOrderInput(e.target.value)}
                  style={{ flex: 1, padding: '10px 14px', fontSize: '13px', borderRadius: '12px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', fontWeight: 600 }}
                />
                <button type="submit" className="btn btn-primary" disabled={returnLookupLoading} style={{ padding: '0 20px', height: '38px', borderRadius: '12px', fontSize: '13px', fontWeight: 700 }}>
                  {returnLookupLoading ? <Loader size={18} className="animate-spin" /> : 'Load'}
                </button>
              </form>

              {returnOrderData?.items && (
                <>
                  <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '12px' }}>
                    <strong style={{ color: 'var(--text-main)' }}>{returnOrderData.order.display_id}</strong>
                    {' · '}
                    {new Date(returnOrderData.order.created_at).toLocaleString()}
                    {' · '}
                    <span style={{ color: 'var(--primary-blue)', fontWeight: 700 }}>
                      ~{Number(returnOrderData.order.hours_remaining_return || 0).toFixed(1)}h left to return
                    </span>
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ textAlign: 'left', color: 'var(--text-muted)', borderBottom: '1px solid var(--border-light)' }}>
                        <th style={{ padding: '10px 8px' }}>Product</th>
                        <th style={{ padding: '10px 8px' }}>Sold</th>
                        <th style={{ padding: '10px 8px' }}>Already returned</th>
                        <th style={{ padding: '10px 8px' }}>Return now</th>
                      </tr>
                    </thead>
                    <tbody>
                      {returnOrderData.items.map((row) => (
                        <tr key={row.product_id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                          <td style={{ padding: '12px 8px' }}>
                            <div style={{ fontWeight: 700 }}>{row.product_name}</div>
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{row.product_code || '—'}</div>
                          </td>
                          <td style={{ padding: '12px 8px' }}>{row.purchased_qty}</td>
                          <td style={{ padding: '12px 8px' }}>{row.already_returned}</td>
                          <td style={{ padding: '12px 8px' }}>
                            <input
                              type="number"
                              min={0}
                              max={row.returnable_qty}
                              value={returnQtyByProduct[row.product_id] ?? 0}
                              disabled={row.returnable_qty <= 0}
                              onChange={(e) => {
                                let v = parseInt(e.target.value, 10);
                                if (Number.isNaN(v)) v = 0;
                                v = Math.max(0, Math.min(row.returnable_qty, v));
                                setReturnQtyByProduct((prev) => ({ ...prev, [row.product_id]: v }));
                              }}
                              style={{ width: '64px', padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '13px', background: 'var(--bg-surface)', fontWeight: 600 }}
                            />
                            <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginLeft: '6px' }}>max {row.returnable_qty}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <label style={{ display: 'block', marginTop: '16px', fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)' }}>REASON (OPTIONAL)</label>
                  <input
                    type="text"
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="e.g. Wrong item / defective"
                    style={{ width: '100%', marginTop: '6px', padding: '12px', borderRadius: '10px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)' }}
                  />
                </>
              )}
            </div>
          ) : (
            <>
          <div 
            className="card glass" 
            style={{ 
              padding: '2px', 
              display: 'flex', 
              alignItems: 'center', 
              borderRadius: '12px', 
              border: isSearchFocused ? '2px solid var(--primary-blue)' : '1px solid var(--border-light)', 
              boxShadow: isSearchFocused ? '0 0 0 3px rgba(var(--primary-blue-rgb), 0.12)' : 'none',
              transition: 'all 0.2s ease',
              background: 'var(--bg-surface)'
            }}
          >
            <div style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', color: isSearchFocused ? 'var(--primary-blue)' : 'var(--text-muted)' }}>
              <Barcode size={20} />
            </div>
            <input 
              ref={searchInputRef}
              autoFocus
              type="text" 
              placeholder="Search product name or exact code..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setIsSearchFocused(false)}
              style={{ 
                flex: 1, 
                border: 'none', 
                background: 'transparent', 
                outline: 'none', 
                fontSize: '14px', 
                color: 'var(--text-main)', 
                fontWeight: 600, 
                padding: '10px 0' 
              }}
            />
          </div>

          {searchQuery && filteredProducts.length > 0 && (
            <div className="card glass animate-fade-in" style={{ position: 'absolute', width: '100%', marginTop: '80px', zIndex: 100, padding: '8px', boxShadow: '0 10px 40px rgba(0,0,0,0.2)' }}>
               {filteredProducts.slice(0, 6).map(p => {
                 const isOutOfStock = p.stock_quantity <= 0;
                 return (
                   <div 
                     key={p.id} 
                     onClick={() => { addToCart(p); setSearchQuery(''); }}
                     style={{ padding: '12px 16px', borderRadius: '8px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: isOutOfStock ? 0.4 : 1 }}
                     className="hover-bg"
                   >
                     <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{ width: '40px', height: '40px', background: 'var(--bg-surface-secondary)', borderRadius: '6px', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                           {p.image_url ? <img src={formatImageUrl(p.image_url)} alt={p.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Package size={20} opacity={0.3} />}
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '14px' }}>{p.name}</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            Code: {p.product_code || '---'} | Stock: {p.stock_quantity}
                          </div>
                        </div>
                     </div>
                     <div style={{ fontWeight: 800, color: 'var(--primary-blue)' }}>GH₵ {Number(p.price || 0).toFixed(2)}</div>
                   </div>
                 );
               })}
            </div>
          )}
            </>
          )}

          <div className="card glass" style={{ padding: '0', minHeight: '400px' }}>
            <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
               <h3 style={{ fontSize: '14px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{posMode === 'return' ? 'Return queue' : 'Current Items'}</h3>
               <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{posMode === 'return' ? 'POS 48h window' : `Items: ${cart.length}`}</span>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-light)', fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  <th style={{ padding: '12px 24px' }}>Description</th>
                  <th style={{ padding: '12px 24px' }}>Unit Price</th>
                  <th style={{ padding: '12px 24px', width: '120px' }}>Quantity</th>
                  <th style={{ padding: '12px 24px', textAlign: 'right' }}>Extension</th>
                  <th style={{ padding: '12px 24px', width: '50px' }}></th>
                </tr>
              </thead>
              <tbody>
                {posMode === 'return' ? (
                  <tr>
                    <td colSpan={5} style={{ padding: '48px 24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px', lineHeight: 1.6 }}>
                      Use <strong style={{ color: 'var(--text-main)' }}>Load</strong> above to pull line items from a POS receipt.
                      Partial returns are allowed until each line is fully returned. Online orders must use <strong>Sales → Returns</strong>.
                    </td>
                  </tr>
                ) : cart.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: '100px 0', textAlign: 'center' }}>
                       <div style={{ color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
                          <Search size={48} opacity={0.2} />
                          <div style={{ maxWidth: '280px' }}>
                            <p style={{ fontWeight: 700, color: 'var(--text-main)', marginBottom: '4px' }}>No items added</p>
                            <p style={{ fontSize: '13px' }}>Scan a barcode or type a product name to begin.</p>
                          </div>
                       </div>
                    </td>
                  </tr>
                ) : (
                  cart.map(item => (
                    <tr key={item.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                      <td style={{ padding: '16px 24px' }}>
                        <div style={{ fontWeight: 700, fontSize: '14px' }}>{item.name}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{item.product_code || 'No Code'}</div>
                      </td>
                      <td style={{ padding: '16px 24px', fontSize: '14px', fontWeight: 600 }}>GH₵ {Number(item.price || 0).toFixed(2)}</td>
                      <td style={{ padding: '16px 24px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--bg-surface-secondary)', borderRadius: '20px', padding: '2px 4px', width: 'fit-content' }}>
                          <button 
                            className="btn" 
                            style={{ 
                              padding: 0, 
                              minWidth: '24px', 
                              width: '24px', 
                              height: '24px', 
                              borderRadius: '50%', 
                              background: 'var(--bg-surface)', 
                              display: 'flex', 
                              alignItems: 'center', 
                              justifyContent: 'center',
                              border: '1px solid var(--border-light)',
                              boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                              cursor: 'pointer'
                            }} 
                            onClick={() => updateQuantity(item.id, -1)}
                          >
                            <Minus size={12} />
                          </button>
                          <span style={{ fontWeight: 800, minWidth: '20px', textAlign: 'center', fontSize: '13px' }}>{item.quantity}</span>
                          <button 
                            className="btn" 
                            style={{ 
                              padding: 0, 
                              minWidth: '24px', 
                              width: '24px', 
                              height: '24px', 
                              borderRadius: '50%', 
                              background: 'var(--bg-surface)', 
                              display: 'flex', 
                              alignItems: 'center', 
                              justifyContent: 'center',
                              border: '1px solid var(--border-light)',
                              boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                              cursor: 'pointer'
                            }} 
                            onClick={() => updateQuantity(item.id, 1)}
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      </td>
                      <td style={{ padding: '16px 24px', textAlign: 'right', fontWeight: 800, fontSize: '15px' }}>
                        GH₵ {(item.price * item.quantity).toLocaleString()}
                      </td>
                      <td style={{ padding: '16px 24px' }}>
                        <button onClick={() => updateQuantity(item.id, -item.quantity)} style={{ background: 'transparent', border: 'none', color: 'var(--danger)', cursor: 'pointer' }}>
                          <Trash2 size={18} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', position: 'sticky', top: '32px' }}>
           <div className="card glass" style={{ padding: '32px' }}>
              {posMode === 'return' ? (
                <>
                  {refundStep ? (
                    /* ── Refund Step ── */
                    <div className="animate-fade-in">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                        <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: 'var(--success-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <CheckCircle2 size={18} style={{ color: 'var(--success)' }} />
                        </div>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '14px' }}>Return Confirmed</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Issue a refund for ORD-{refundOrderId}?</div>
                        </div>
                      </div>

                      <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', display: 'block', marginBottom: '6px' }}>REFUND AMOUNT (GH₵)</label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={refundAmount}
                        onChange={(e) => setRefundAmount(e.target.value)}
                        style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', fontSize: '20px', fontWeight: 800, marginBottom: '16px' }}
                      />

                      <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', display: 'block', marginBottom: '8px' }}>REFUND METHOD</label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '16px' }}>
                        <button
                          type="button"
                          className={`btn ${refundMethod === 'cash' ? 'btn-primary' : 'btn-secondary'}`}
                          style={{ fontSize: '11px', height: '42px' }}
                          onClick={() => setRefundMethod('cash')}
                        >
                          <Banknote size={14} /> CASH
                        </button>
                        <button
                          type="button"
                          className={`btn ${refundMethod === 'paystack' ? 'btn-primary' : 'btn-secondary'}`}
                          style={{ fontSize: '11px', height: '42px' }}
                          onClick={() => setRefundMethod('paystack')}
                        >
                          <CreditCard size={14} /> PAYSTACK
                        </button>
                      </div>

                      <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', display: 'block', marginBottom: '6px' }}>NOTE (OPTIONAL)</label>
                      <input
                        type="text"
                        placeholder="e.g. Handed cash at counter"
                        value={refundNote}
                        onChange={(e) => setRefundNote(e.target.value)}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', fontSize: '13px', marginBottom: '20px' }}
                      />

                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ width: '100%', height: '52px', fontSize: '14px', fontWeight: 900, borderRadius: '14px', marginBottom: '10px' }}
                        onClick={handleIssueRefund}
                        disabled={refundProcessing}
                      >
                        {refundProcessing ? <Loader size={18} className="animate-spin" /> : `ISSUE REFUND · GH₵ ${parseFloat(refundAmount || 0).toFixed(2)}`}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ width: '100%', height: '40px', fontSize: '12px', fontWeight: 700, borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                        onClick={handleSkipRefund}
                        disabled={refundProcessing}
                      >
                        <SkipForward size={14} /> SKIP REFUND
                      </button>
                    </div>
                  ) : (
                    <>
                      <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '20px' }}>
                        Returns are limited to <strong>POS sales</strong> and must start within <strong>48 hours</strong> of the original transaction time. Inventory increases when you confirm.
                      </p>
                      <button
                        type="button"
                        className={`btn btn-primary ${returnProcessing ? 'spinning' : ''}`}
                        style={{ width: '100%', height: '56px', fontSize: '15px', fontWeight: 900, borderRadius: '16px' }}
                        onClick={handleProcessPosReturn}
                        disabled={returnProcessing || !returnOrderData?.items}
                      >
                        {returnProcessing ? 'PROCESSING…' : 'CONFIRM RETURN & RESTOCK'}
                      </button>
                    </>
                  )}
                </>
              ) : (
                <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: 32 }}>
                 <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)', fontSize: '14px', fontWeight: 600 }}>
                    <span>Items Count</span>
                    <span>{cart.reduce((s, i) => s + i.quantity, 0)}</span>
                  </div>
                  <div style={{ marginTop: '12px', padding: '16px 0', borderTop: '2px dashed var(--border-light)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                      <div><span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Total Due</span>{discountAmount > 0 && <div className="pos-discount-line">Discount − GH₵ {discountAmount.toFixed(2)}</div>}</div>
                      <span style={{ fontSize: '32px', fontWeight: 950, color: 'var(--primary-blue)', lineHeight: 1 }}>GH₵ {total.toLocaleString(undefined,{minimumFractionDigits:2})}</span>
                    </div>
                  </div>
              </div>

              <div style={{ marginBottom: '24px' }}>
                <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', marginBottom: '8px', display: 'block' }}>PAYMENT METHOD</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <button className={`btn ${paymentMethod === 'cash' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setPaymentMethod('cash')} style={{ fontSize: '10px', height: '48px', padding: '0' }}><Banknote size={16} /> CASH</button>
                    <button className={`btn ${paymentMethod === 'momo' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setPaymentMethod('momo')} style={{ fontSize: '10px', height: '48px', padding: '0' }}><Zap size={16} /> MOMO</button>
                </div>
              </div>

              <div className="pos-sale-tools-summary">
                <div className="pos-tool-summary"><UserRound size={15}/><div><span>Customer</span><strong>{selectedCustomer?.name || 'Walk-in customer'}</strong></div></div>
                <div className="pos-tool-summary"><Percent size={15}/><div><span>Discount</span><strong>{discountAmount > 0 ? `GH₵ ${discountAmount.toFixed(2)}` : 'None'}</strong></div></div>
                <button type="button" className="btn btn-secondary pos-tools-open" onClick={() => setShowOpsPanel(true)}>Manage sale</button>
              </div>
              <div style={{ marginBottom: '32px' }}>
                <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', marginBottom: '8px', display: 'block' }}>CUSTOMER EMAIL (OPTIONAL)</label>
                <input 
                  type="email" 
                  placeholder="e.g. customer@example.com" 
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  style={{ width: '100%', padding: '14px 16px', borderRadius: '12px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', fontSize: '13px', fontWeight: 600 }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <button type="button" className="btn btn-secondary" style={{ height: '48px', fontWeight: 800 }} onClick={holdCurrentSale} disabled={cart.length === 0}>
                  <Pause size={16} /> HOLD <kbd>F4</kbd>
                </button>
                <button type="button" className="btn btn-primary" style={{ height: '56px', fontSize: '15px', fontWeight: 900, borderRadius: '14px' }} onClick={() => setShowPaymentModal(true)} disabled={cart.length === 0 || processing}>
                  TAKE PAYMENT <kbd>F8</kbd>
                </button>
              </div>
              <button type="button" className="pos-held-link" onClick={() => setShowOpsPanel(true)}><MoreHorizontal size={14} /> Sale tools</button>
              <button type="button" className="pos-held-link" onClick={() => setShowHeldSales(true)} disabled={heldSales.length === 0}>
                <Play size={14} /> Held sales <span>{heldSales.length}</span>
              </button>
              <button type="button" className="pos-held-link" onClick={() => setShowShiftPanel(true)}>
                <Banknote size={14} /> Cash session {shift?.status === 'open' ? <span>OPEN</span> : <span>F6</span>}
              </button>
                </>
              )}
           </div>
        </div>
      </div>

      {showOpsPanel && (
        <div className="pos-modal-backdrop" role="dialog" aria-modal="true" aria-label="Sale tools">
          <div className="pos-ops-modal">
            <div className="pos-modal-head"><div><div className="pos-eyebrow">SALE TOOLS</div><h2>Customer & adjustments</h2><p>Attach a customer, apply a discount, or record till cash movement.</p></div><button className="pos-icon-button" onClick={() => setShowOpsPanel(false)}><X size={20}/></button></div>
            <section className="pos-ops-section"><div className="pos-ops-section-head"><div><strong>Customer</strong><span>Optional account for loyalty and receipts.</span></div>{selectedCustomer && <button className="pos-text-button" onClick={()=>setSelectedCustomer(null)}>Clear</button>}</div><input className="pos-ops-input" value={customerQuery} onChange={e=>setCustomerQuery(e.target.value)} placeholder="Search name, email or phone…" />{selectedCustomer ? <div className="pos-selected-customer"><UserRound size={18}/><div><strong>{selectedCustomer.name}</strong><span>{selectedCustomer.email || selectedCustomer.phone || 'Customer account'}</span></div></div> : <div className="pos-customer-results">{filteredCustomers.map(c=><button key={c.id} onClick={()=>{setSelectedCustomer(c);setCustomerQuery('')}}><UserRound size={16}/><span><strong>{c.name}</strong><small>{c.email || c.phone || '—'}</small></span></button>)}</div>}</section>
            <section className="pos-ops-section"><div className="pos-ops-section-head"><div><strong>Discount</strong><span>Applied to the current sale.</span></div></div><div className="pos-discount-controls"><select value={discountType} onChange={e=>setDiscountType(e.target.value)}><option value="amount">Fixed amount</option><option value="percent">Percentage</option></select><input className="pos-ops-input" type="number" min="0" step="0.01" value={discountValue} onChange={e=>setDiscountValue(e.target.value)} placeholder="0.00" /></div><div className="pos-ops-total"><span>Subtotal</span><strong>GH₵ {subtotal.toFixed(2)}</strong><span>Discount</span><strong>− GH₵ {discountAmount.toFixed(2)}</strong><span>Total</span><strong>GH₵ {total.toFixed(2)}</strong></div></section>
            <section className="pos-ops-section"><div className="pos-ops-section-head"><div><strong>Sale note</strong><span>Optional internal note for this transaction.</span></div></div><textarea className="pos-ops-input pos-ops-textarea" value={notes} onChange={e=>setNotes(e.target.value.slice(0,500))} placeholder="e.g. Customer requested pickup tomorrow…" rows={3} /></section>
            <section className="pos-ops-section"><div className="pos-ops-section-head"><div><strong>Cash movement</strong><span>For petty cash, float top-ups, or withdrawals.</span></div></div><div className="pos-discount-controls"><select value={cashMovementType} onChange={e=>setCashMovementType(e.target.value)}><option value="in">Cash in</option><option value="out">Cash out</option></select><input className="pos-ops-input" type="number" min="0" step="0.01" value={cashMovementAmount} onChange={e=>setCashMovementAmount(e.target.value)} placeholder="Amount" /></div><input className="pos-ops-input" value={cashMovementReason} onChange={e=>setCashMovementReason(e.target.value)} placeholder="Reason"/><button className="btn btn-secondary" onClick={addCashMovement} disabled={opsLoading || !shift?.id}><WalletCards size={16}/> Record movement</button></section>
            <div className="pos-modal-actions"><button className="btn btn-primary" onClick={()=>setShowOpsPanel(false)}>Done</button></div>
          </div>
        </div>
      )}

      {showShiftPanel && (
        <div className="pos-modal-backdrop" role="dialog" aria-modal="true" aria-label="Cash session">
          <div className="pos-shift-modal">
            <div className="pos-modal-head">
              <div><div className="pos-eyebrow">CASH CONTROL</div><h2>Cash session</h2><p>Keep the till state clear at the start and end of a shift.</p></div>
              <button className="pos-icon-button" onClick={() => setShowShiftPanel(false)} aria-label="Close cash session"><X size={20}/></button>
            </div>
            {shift?.status === 'open' ? (
              <>
                <div className="pos-shift-status"><span className="pos-status-dot online"></span><div><strong>Session open</strong><small>Opened {new Date(shift.openedAt).toLocaleString()}</small></div></div>
                <div className="pos-shift-stat"><span>Opening cash</span><strong>GH₵ {Number(shift.openingCash || 0).toLocaleString(undefined,{minimumFractionDigits:2})}</strong></div>
                <div className="pos-shift-breakdown">
                  <div><span>Cash sales</span><strong>GH₵ {Number(shiftSummary?.cash_sales||0).toLocaleString(undefined,{minimumFractionDigits:2})}</strong><small>{shiftSummary?.cash_sales_count||0} sales</small></div>
                  <div><span>Mobile money</span><strong>GH₵ {Number(shiftSummary?.momo_sales||0).toLocaleString(undefined,{minimumFractionDigits:2})}</strong><small>{shiftSummary?.momo_sales_count||0} sales</small></div>
                  <div><span>Card</span><strong>GH₵ {Number(shiftSummary?.card_sales||0).toLocaleString(undefined,{minimumFractionDigits:2})}</strong><small>{shiftSummary?.card_sales_count||0} sales</small></div>
                </div>
                <div className="pos-shift-expected"><span>Expected cash in till</span><strong>GH₵ {Number(shiftSummary?.expected_cash ?? (Number(shift.openingCash||0)+Number(shiftSummary?.cash_sales||0))).toLocaleString(undefined,{minimumFractionDigits:2})}</strong><small>Opening cash + cash sales − cash refunds + cash in − cash out.</small>{shiftSummary?.variance !== null && shiftSummary?.variance !== undefined && <small className={Number(shiftSummary.variance) === 0 ? 'pos-variance-ok' : 'pos-variance-warning'}>Last counted variance: GH₵ {Number(shiftSummary.variance).toFixed(2)}</small>}</div>
                <label className="pos-field-label">Closing cash count</label>
                <div className="pos-money-input"><span>GH₵</span><input autoFocus type="number" min="0" step="0.01" value={closingCash} onChange={e=>setClosingCash(e.target.value)} placeholder="0.00" /></div>
                <button className="btn btn-primary" style={{width:'100%',marginTop:16}} onClick={closeShift}>Close cash session</button>
              </>
            ) : (
              <>
                <div className="pos-shift-status"><span className="pos-status-dot"></span><div><strong>No open session</strong><small>Start a cash session before trading if your shop uses till accountability.</small></div></div>
                <label className="pos-field-label">Opening cash</label>
                <div className="pos-money-input"><span>GH₵</span><input autoFocus type="number" min="0" step="0.01" value={openingCash} onChange={e=>setOpeningCash(e.target.value)} placeholder="0.00" /></div>
                <button className="btn btn-primary" style={{width:'100%',marginTop:16}} onClick={openShift}>Open cash session</button>
              </>
            )}
            {shift?.status === 'closed' && <div className="pos-shift-closed"><strong>Last session closed</strong><span>{new Date(shift.closedAt).toLocaleString()} · GH₵ {Number(shift.closingCash || 0).toLocaleString(undefined,{minimumFractionDigits:2})}</span><button className="btn btn-secondary" onClick={clearShift}>Clear history</button></div>}
            <div className="pos-shortcut-hint"><Keyboard size={14}/> F6 opens cash control</div>
          </div>
        </div>
      )}

      {showPaymentModal && (
        <div className="pos-modal-backdrop" role="dialog" aria-modal="true" aria-label="Take payment">
          <div className="pos-payment-modal">
            <div className="pos-modal-head">
              <div>
                <div className="pos-eyebrow">PAYMENT</div>
                <h2>Take payment</h2>
                <p>{cart.reduce((s, i) => s + i.quantity, 0)} items · {cart.length} lines</p>
              </div>
              <button className="pos-icon-button" onClick={() => setShowPaymentModal(false)} aria-label="Close payment"><X size={20}/></button>
            </div>
            <div className="pos-payment-total"><span>Total due</span><strong>GH₵ {total.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong></div>
            <div className="pos-payment-methods">
              <button className={paymentMethod === 'cash' ? 'active' : ''} onClick={() => setPaymentMethod('cash')}><Banknote size={20}/><span>Cash</span></button>
              <button className={paymentMethod === 'momo' ? 'active' : ''} onClick={() => setPaymentMethod('momo')}><Zap size={20}/><span>Mobile Money</span></button>
            </div>
            {paymentMethod === 'cash' && (
              <div className="pos-cash-section">
                <label>Cash received</label>
                <div className="pos-money-input"><span>GH₵</span><input autoFocus type="number" min={total} step="0.01" value={cashReceived} onChange={e => setCashReceived(e.target.value)} placeholder={total.toFixed(2)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleCheckout(); } }}/></div>
                <div className="pos-quick-cash">
                  {[total, Math.ceil(total / 10) * 10, Math.ceil(total / 50) * 50, Math.ceil(total / 100) * 100].filter((v,i,a)=>a.indexOf(v)===i && v >= total).slice(0,4).map(v => <button key={v} onClick={() => setCashReceived(v.toFixed(2))}>GH₵ {v.toFixed(2)}</button>)}
                </div>
                <div className="pos-change"><span>Change</span><strong>GH₵ {Math.max(0, Number(cashReceived || 0) - total).toLocaleString(undefined,{minimumFractionDigits:2})}</strong></div>
              </div>
            )}
            {paymentMethod === 'momo' && <div className="pos-payment-note"><CircleDollarSign size={18}/><span>Confirm the customer's mobile-money payment before completing the sale.</span></div>}
            <div className="pos-modal-actions">
              <button className="btn btn-secondary" onClick={() => setShowPaymentModal(false)}>Back</button>
              <button className="btn btn-primary" onClick={handleCheckout} disabled={processing || (paymentMethod === 'cash' && Number(cashReceived || 0) < total)}>
                {processing ? <Loader size={18} className="animate-spin"/> : <><CheckCircle2 size={18}/> Complete sale</>}
              </button>
            </div>
            <div className="pos-shortcut-hint"><Keyboard size={14}/> Enter completes · Esc closes</div>
          </div>
        </div>
      )}

      {showRecentSales && (
        <div className="pos-drawer-backdrop" role="dialog" aria-modal="true" aria-label="Recent sales">
          <aside className="pos-recent-drawer">
            <div className="pos-modal-head">
              <div><div className="pos-eyebrow">TRANSACTION HISTORY</div><h2>Recent sales</h2><p>Latest orders available to this POS account.</p></div>
              <button className="pos-icon-button" onClick={() => setShowRecentSales(false)} aria-label="Close recent sales"><X size={20}/></button>
            </div>
            {recentSalesLoading ? (
              <div className="pos-recent-empty"><Loader size={20} className="animate-spin"/> Loading sales…</div>
            ) : recentSales.length === 0 ? (
              <div className="pos-recent-empty"><Package size={28}/><strong>No recent sales</strong><span>Completed transactions will appear here.</span></div>
            ) : (
              <div className="pos-recent-list">
                {recentSales.map(order => (
                  <div className="pos-recent-row" key={order.id}>
                    <div><strong>{order.id}</strong><span>{order.customer || 'Walk-in customer'} · {order.date ? new Date(order.date).toLocaleString() : '—'}</span></div>
                    <div className="pos-recent-actions"><strong>GH₵ {Number(order.amount || 0).toLocaleString(undefined,{minimumFractionDigits:2})}</strong><button className="pos-icon-button" title="Void sale" onClick={()=>voidRecentSale(order.id)} disabled={opsLoading}><ShieldCheck size={15}/></button></div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>
      )}

      {showHeldSales && (
        <div className="pos-modal-backdrop" role="dialog" aria-modal="true" aria-label="Held sales">
          <div className="pos-held-modal">
            <div className="pos-modal-head"><div><div className="pos-eyebrow">SAVED LOCALLY</div><h2>Held sales</h2><p>Resume a sale without losing the current cart.</p></div><button className="pos-icon-button" onClick={() => setShowHeldSales(false)}><X size={20}/></button></div>
            {heldSales.length === 0 ? <div className="pos-held-empty">No held sales.</div> : <div className="pos-held-list">{heldSales.map(sale => <button className="pos-held-row" key={sale.id} onClick={() => resumeHeldSale(sale)}><div><strong>{sale.cart.reduce((n,i)=>n+i.quantity,0)} items</strong><span>{new Date(sale.createdAt).toLocaleString()}</span></div><strong>GH₵ {sale.cart.reduce((n,i)=>n+i.price*i.quantity,0).toLocaleString(undefined,{minimumFractionDigits:2})}</strong><Play size={16}/></button>)}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
