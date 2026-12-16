import { CartContext } from '../hooks/useCart';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useUser } from '../hooks/useUser';
import { syncCart, fetchServerCart, validateCoupon } from '../services/api';
import { useNotifications } from '../hooks/useNotifications';





export const CartProvider = ({ children }) => {
  const { user } = useUser();
  const { addToast } = useNotifications();

  // Cart lives in the DB — no localStorage
  const [cartItems, setCartItems] = useState([]);
  const [isCartLoading, setIsCartLoading] = useState(true);

  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const couponRequest = useRef(0);
  const couponSelection = useRef('');

  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [couponError, setCouponError] = useState('');
  const lastUserId = useRef(null);
  const lastCartItemsRef = useRef(null);
  const isInitialLoadRef = useRef(true);
  const isFetchingRef = useRef(false);

  // ── Load from DB whenever the user changes (login / switch account) ──
  useEffect(() => {
    if (!user) {
      // Logged out — clear in-memory cart
      setCartItems([]);
      setAppliedCoupon(null);
      lastUserId.current = null;
      lastCartItemsRef.current = null;
      isInitialLoadRef.current = true;
      isFetchingRef.current = false;
      setIsCartLoading(false);
      return;
    }

    // Switched accounts — reset the sync refs
    if (lastUserId.current !== user.id) {
      lastUserId.current = user.id;
      lastCartItemsRef.current = null;
      isInitialLoadRef.current = true;
    }

    // Don't fire a concurrent duplicate request
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    setIsCartLoading(true);

    const loadFromServer = async () => {
      try {
        const serverCart = await fetchServerCart();
        setCartItems(serverCart || []);
        lastCartItemsRef.current = serverCart || [];
      } catch {
        setCartItems([]);
        lastCartItemsRef.current = [];
      } finally {
        isFetchingRef.current = false;
        setIsCartLoading(false);
      }
    };

    loadFromServer();
  }, [user]);

  // ── Sync to DB on every cart change (debounced) ──
  useEffect(() => {
    if (!user) return;
    
    // Skip sync during initial load to prevent unnecessary API call
    if (isInitialLoadRef.current) {
      isInitialLoadRef.current = false;
      return;
    }

    // Only sync if cart items actually changed (compare with previous state)
    const currentCartString = JSON.stringify(cartItems);
    const previousCartString = JSON.stringify(lastCartItemsRef.current);
    
    if (currentCartString === previousCartString) {
      return; // No actual change, skip sync
    }

    const performCartSync = async () => {
      try {
        await syncCart(cartItems);
        lastCartItemsRef.current = cartItems;
      } catch {
        // Silently fail
      }
    };
    
    const timeoutId = setTimeout(performCartSync, 1000);
    return () => clearTimeout(timeoutId);
  }, [cartItems, user]);

  const addToCart = (product, quantity = 1, color = 'Default') => {
    if (!user) {
        addToast('Please login to add items to an active cart', 'error');
        return;
    }
    setCartItems(prev => {
      const existingItemIndex = prev.findIndex(
        item => item.id === product.id && item.selectedColor === color
      );

      if (existingItemIndex > -1) {
        const updatedItems = [...prev];
        updatedItems[existingItemIndex].quantity += quantity;
        return updatedItems;
      }

      return [...prev, { ...product, quantity, selectedColor: color, selected_color: color === 'Default' ? null : color }];
    });
  };

  const removeFromCart = (itemId, color) => {
    setCartItems(prev => prev.filter(item => !(item.id === itemId && item.selectedColor === color)));
  };

  const updateQuantity = (itemId, color, delta) => {
    setCartItems(prev => {
      return prev.map(item => {
        if (item.id === itemId && item.selectedColor === color) {
          const newQty = Math.max(1, item.quantity + delta);
          return { ...item, quantity: newQty };
        }
        return item;
      });
    });
  };

  const clearCart = () => {
    setCartItems([]);
    setAppliedCoupon(null);
  };

  const removeCheckedOutItems = (checkedItems) => {
    // checkedItems = array of cart item objects that were ordered
    setCartItems(prev => prev.filter(
      item => !checkedItems.some(
        c => c.id === item.id && c.selectedColor === item.selectedColor
      )
    ));
  };

  const validateSelection = useCallback(async (code, items) => {
    const request = ++couponRequest.current;
    const selection = JSON.stringify([code, items.map(item => [item.id, item.quantity])]);
    const total = items.reduce((sum, item) => sum + Number(item.price) * Number(item.quantity), 0);
    let result;
    try { result = await validateCoupon(code, total, items); }
    catch (error) {
      if (request !== couponRequest.current) return null;
      throw error;
    }
    if (request !== couponRequest.current) return null;
    couponSelection.current = selection;
    if (result.success) {
      setAppliedCoupon(result.coupon);
      setCouponError('');
    } else {
      setAppliedCoupon(null);
      setCouponError(result.error || 'This coupon is unavailable for the selected items.');
    }
    return result;
  }, []);

  const revalidateCoupon = useCallback(async (items) => {
    const code = appliedCoupon?.code;
    if (!code || couponSelection.current === JSON.stringify([code, items.map(item => [item.id, item.quantity])])) return;
    try { await validateSelection(code, items); }
    catch { setAppliedCoupon(null); setCouponError('Unable to refresh this coupon. Please apply it again.'); }
  }, [appliedCoupon?.code, validateSelection]);

  const applyCoupon = async (code, items = cartItems) => {
    if (!code.trim()) return;
    setIsApplyingCoupon(true);
    setCouponError('');
    try {
      const result = await validateSelection(code.trim(), items);
      if (result?.success) {
        addToast('Coupon applied successfully', 'success');
        return true;
      } else {
        if (result) setCouponError(result.error || 'Invalid coupon code');
        return false;
      }
    } catch {
      setAppliedCoupon(null);
      setCouponError('Error validating coupon. Please try again.');
      return false;
    } finally {
      setIsApplyingCoupon(false);
    }
  };

  const removeCoupon = () => {
    couponRequest.current++;
    couponSelection.current = '';
    setAppliedCoupon(null);
    setCouponError('');
    addToast('Coupon removed', 'info');
  };

  const subtotal = cartItems.reduce((acc, item) => acc + (parseFloat(item.price) * item.quantity), 0);
  const cartCount = cartItems.length;

  return (
    <CartContext.Provider value={{ 
      cartItems, 
      isCartLoading,
      addToCart, 
      removeFromCart, 
      updateQuantity, 
      clearCart,
      removeCheckedOutItems,
      subtotal,
      cartCount,
      appliedCoupon,
      applyCoupon,
      revalidateCoupon,
      removeCoupon,
      isApplyingCoupon,
      couponError
    }}>
      {children}
    </CartContext.Provider>
  );
};
