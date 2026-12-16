import { subscribeStockNotification } from '../services/api';
import React, { useState, memo } from "react";
import {
  X,
  Star,
  Heart,
  ShoppingCart,
  GitCompareArrows,
  Bell,
} from "lucide-react";
import { useSettings } from "../hooks/useSettings";
import { useWishlist } from "../hooks/useWishlist";
import { useUser } from "../hooks/useUser";
import { useCart } from "../hooks/useCart";
import { useNotifications } from "../hooks/useNotifications";
import { useComparison } from "../hooks/useComparison";
import { firstProductVariant, productColorOptions, productVariantOptions, variantColor } from "../utils/productColors";
import { variantPricing } from "../utils/productPricing";
import { productSummary } from "../utils/productSummary";
import ItemShippingBadge from './ItemShippingBadge';

function ProductCard({
  id,
  name,
  price,
  image,
  rating,
  discount_percent,
  sale_ends_at,
  stock_quantity,
  category,
  status = "active",
  onClick,
  onRemove,
  description,
  product_code,
  specs,
  viewMode = "grid",
  variants = [],
  colors = [],
  shipping_fee_cents,
}) {
  const [imgLoaded, setImgLoaded] = useState(false);
  const [isNotifying, setIsNotifying] = useState(false);
  const { formatPrice } = useSettings();
  const safeRating = parseFloat(rating) || 0;
  const summary = productSummary(description, specs);

  const discount = variantPricing({price, discount_percent, sale_ends_at}).discount;
  const isSaleActive = discount > 0;
  const variantOptions = productVariantOptions({variants});
  const colorOptions = productColorOptions({variants, colors});
  const requiresOptionChoice = variantOptions.length > 1 || colorOptions.length > 1;
  const defaultVariant = firstProductVariant({variants, colors});
  const defaultColor = variantColor(defaultVariant) || (colorOptions.length === 1 ? colorOptions[0] : 'Default');
  const optionPrices = variantOptions.map(v => variantPricing({price, discount_percent, sale_ends_at}, v));
  const shownPrice = optionPrices.length ? optionPrices.reduce((a,b) => a.price <= b.price ? a : b) : variantPricing({price, discount_percent, sale_ends_at});
  const effectivePrice = shownPrice.price;
  const stockQty = Number.isFinite(Number(stock_quantity))
    ? Number(stock_quantity)
    : null;

  // Use hooks for wishlist, user, comparison state
  const { toggleWishlist, isInWishlist } = useWishlist();
  const { user, openAuthModal } = useUser();
  const { addToCart } = useCart();
  const { addToast } = useNotifications();
  const { addToCompare, removeFromCompare, isInCompare, compareList } =
    useComparison();
  const isOutOfStock =
    status === "out_of_stock" || (stockQty !== null && stockQty <= 0);
  const inWishlist = isInWishlist(id);
  const inCompare = isInCompare(id);
  const compareAtMax = compareList.length >= 3 && !inCompare;

  const handleWishlistClick = (e) => {
    e.stopPropagation();
    if (!user) {
      openAuthModal("signin");
      return;
    }
    toggleWishlist({
      shipping_fee_cents,
      id,
      name,
      price: effectivePrice,
      original_price: price,
      discount_percent: discount,
      image,
      rating,
    });
  };

  const handleAddToCart = (e) => {
    e.stopPropagation();
    if (isOutOfStock) return;
    if (requiresOptionChoice) { onClick?.(); return; }
    if (!user) {
      if (openAuthModal) openAuthModal("signin");
      return;
    }
    const selectedPricing = variantPricing({price, discount_percent, sale_ends_at}, defaultVariant);
    addToCart({
      shipping_fee_cents,
      id: defaultVariant ? `${id}-${defaultVariant.id}` : id,
      product_id: id,
      name,
      price: selectedPricing.price,
      original_price: selectedPricing.original,
      discount_percent: selectedPricing.discount,
      image,
      rating,
      variant_id: defaultVariant ? Number(defaultVariant.id) : null,
      variant_sku: defaultVariant?.sku || null,
      selected_attributes: defaultVariant?.attributes || null,
    }, 1, defaultColor);
    const source = e.currentTarget.closest('.store-product-card')?.querySelector('.product-image');
    const isActuallyVisible = (element) => {
      if (!element || element.getClientRects().length === 0) return false;
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
    };
    const headerCart = document.querySelector('[data-cart-target="header"]');
    const sidePanelCart = document.querySelector('[data-cart-target="side-panel"]');
    const cart = isActuallyVisible(headerCart) ? headerCart : sidePanelCart;
    if (source && cart && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const from = source.getBoundingClientRect();
      const cartIcon = cart.querySelector('svg') || cart;
      const to = cartIcon.getBoundingClientRect();
      const startX = from.left + from.width / 2;
      const startY = from.top + from.height / 2;
      const endX = to.left + to.width / 2;
      // Land on the upper edge of the cart icon so the item finishes its flight rising into it.
      const endY = Math.min(to.top + to.height * .25, startY - 12);
      const deltaX = endX - startX;
      const deltaY = endY - startY;
      const flyingImage = source.cloneNode();
      Object.assign(flyingImage.style, {
        position: 'fixed', left: `${startX}px`, top: `${startY}px`,
        width: '54px', height: '54px', objectFit: 'contain',
        padding: '4px', boxSizing: 'border-box', borderRadius: '12px',
        border: '2px solid rgba(255,255,255,.92)', background: '#fff',
        zIndex: '99999', pointerEvents: 'none',
        boxShadow: '0 10px 26px rgba(7,16,30,.3)', opacity: '1',
        transform: 'translate(-50%, -50%)',
      });
      flyingImage.alt = '';
      flyingImage.setAttribute('aria-hidden', 'true');
      document.body.appendChild(flyingImage);
      flyingImage.animate([
        { offset: 0, transform: 'translate(-50%, -50%) scale(.82)', opacity: 0 },
        { offset: .12, transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
        { offset: .62, transform: `translate(-50%, -50%) translate(${deltaX * .58}px, ${deltaY * .58 - 60}px) scale(.66)`, opacity: .96 },
        { offset: 1, transform: `translate(-50%, -50%) translate(${deltaX}px, ${deltaY}px) scale(.16)`, opacity: .08 },
      ], { duration: 2150, easing: 'cubic-bezier(.18,.72,.24,1)' }).finished
        .catch(() => {})
        .finally(() => flyingImage.remove());
      cartIcon.animate([
        { transform: 'scale(1)', filter: 'drop-shadow(0 0 0 rgba(84,137,185,0))' },
        { transform: 'scale(1.2)', filter: 'drop-shadow(0 0 7px rgba(84,137,185,.7))' },
        { transform: 'scale(1)', filter: 'drop-shadow(0 0 0 rgba(84,137,185,0))' },
      ], { duration: 520, easing: 'cubic-bezier(.2,.75,.25,1)' });
    }
    addToast(`${name} added to cart`, "success");
  };

  const handleNotifyMe = async (e) => {
    e.stopPropagation();
    if (!user) {
      openAuthModal("signin");
      return;
    }

    setIsNotifying(true);

    try {
      const data = await subscribeStockNotification({product_id: id, email: user.email, phone: user.phone || null, notification_method: 'both'});

      if (data.success) {
        addToast(
          data.message ||
            "You will be notified when this product is back in stock",
          "success",
        );
      } else {
        addToast(data.error || "Failed to request notification", "error");
      }
    } catch {
      addToast("Failed to request notification. Please try again.", "error");
    } finally {
      setIsNotifying(false);
    }
  };

  return (
    <article
      className={`product-card store-product-card ${viewMode === "list" ? "store-product-list" : ""}`}
    >
      <div className="store-product-visual">
        <button
          type="button"
          className="store-product-image-button"
          onClick={onClick}
          aria-label={`View ${name}`}
        >
          {!imgLoaded && (
            <span className="skeleton store-product-image-skeleton" />
          )}
          <img
            src={image}
            alt={name}
            className="product-image"
            loading="lazy"
            onLoad={() => setImgLoaded(true)}
            style={{ opacity: imgLoaded ? 1 : 0 }}
          />
        </button>
        {onRemove ? (
          <button
            type="button"
            className="store-product-save"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(id);
            }}
            aria-label="Remove from wishlist"
          >
            <X size={17} />
          </button>
        ) : (
          <button
            type="button"
            className={`store-product-save ${inWishlist ? "active" : ""}`}
            onClick={handleWishlistClick}
            aria-label={inWishlist ? "Remove from wishlist" : "Add to wishlist"}
          >
            <Heart size={17} fill={inWishlist ? "currentColor" : "none"} />
          </button>
        )}
        {isSaleActive && <span className="store-sale-tag store-discount-badge">−{discount}%</span>}
        {!onRemove && (
          <button
            type="button"
            className={`store-product-compare ${inCompare ? "active" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              inCompare
                ? removeFromCompare(id)
                : addToCompare({
                    shipping_fee_cents,
                    id,
                    name,
                    price,
                    image,
                    rating,
                    discount_percent,
                    sale_ends_at,
                    stock_quantity,
                    status,
                    category,
                    product_code,
                    specs,
                  });
            }}
            disabled={compareAtMax}
            aria-label={inCompare ? "Remove from compare" : "Add to compare"}
            title={
              compareAtMax
                ? "You can compare up to three products"
                : "Compare product specifications"
            }
          >
            <GitCompareArrows size={15} />
            <span>{inCompare ? "Comparing" : "Compare"}</span>
          </button>
        )}
      </div>
      <div className="product-info store-product-info">
        <div className="store-product-meta">
          {category && (
            <span className="store-product-category" title={category}>
              {category}
            </span>
          )}
          <span
            className="store-product-code"
            title={product_code ? `Part no. ${product_code}` : undefined}
          >
            {product_code ? `#${product_code}` : ""}
          </span>
        </div>
        <h3>
          <button type="button" onClick={onClick} title={summary || name}>
            {name}
          </button>
        </h3>
        <p className="store-product-summary" title={summary}>
          {summary}
        </p>
        <div className="store-product-availability">
          <span
            className={
              isOutOfStock
                ? "unavailable"
                : stockQty !== null && stockQty <= 5
                  ? "low-stock"
                  : "available"
            }
          >
            {isOutOfStock
              ? "Out of stock"
              : stockQty === null
                ? "View availability"
                : stockQty <= 5
                  ? `Only ${stockQty} left`
                  : `${stockQty} in stock`}
          </span>
          <span
            className="store-product-rating"
            aria-label={
              safeRating > 0
                ? `Rated ${safeRating.toFixed(1)} out of 5`
                : "Not yet rated"
            }
          >
            <Star size={12} fill="currentColor" />
            {safeRating > 0 ? `${safeRating.toFixed(1)} / 5` : "Not rated"}
          </span>
        </div>
        <ItemShippingBadge cents={shipping_fee_cents}/>
        <div className="store-product-bottom">
          <div className="store-product-prices">
            <strong>{variants.length > 0 ? "From " : ""}{formatPrice(effectivePrice)}</strong>
            {isSaleActive && <del>{formatPrice(shownPrice.original)}</del>}
          </div>
          <button
            type="button"
            className="store-product-cart"
            onClick={isOutOfStock ? handleNotifyMe : handleAddToCart}
            disabled={isNotifying}
            aria-label={
              isOutOfStock ? "Notify me when in stock" : "Add to cart"
            }
            title={isOutOfStock ? "Notify me when in stock" : "Add to cart"}
          >
            {isOutOfStock ? <Bell size={17} /> : <ShoppingCart size={17} />}
            <span>{isOutOfStock ? "Notify me" : "Add to cart"}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

export default memo(ProductCard);
