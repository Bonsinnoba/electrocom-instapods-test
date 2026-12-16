import { ArrowRight, MapPin, ShoppingCart, PackageOpen, Plus, Minus } from "lucide-react";
import TransitionLink from "./TransitionLink";
import { useSettings } from "../hooks/useSettings";
import { useCart } from "../hooks/useCart";
import { useWishlist } from "../hooks/useWishlist";
import { useUser } from "../hooks/useUser";
import { getCatalogCategories } from "../utils/catalogCategories";

function MostSoldPanel({ products, onProductClick, formatPrice, title = "Most sold items" }) {
  const bestSellers = [...products]
    .sort((a, b) => Number(b.total_sold || b.sold || 0) - Number(a.total_sold || a.sold || 0));

  return (
    <section className="store-side-picks">
      <h2>{title}</h2>
      <div className={`store-side-pick-list${bestSellers.length > 4 ? " is-scrollable" : ""}`}>
        {bestSellers.map((product) => (
          <button type="button" key={product.id} onClick={() => onProductClick(product)}>
            <img src={product.image} alt="" loading="lazy" />
            <span>
              <strong>{product.name}</strong>
              <small>{formatPrice(product.price)}</small>
            </span>
            <ArrowRight size={13} />
          </button>
        ))}
      </div>
    </section>
  );
}

function ExplorePanel({ products, onProductClick, formatPrice }) {
  return (
    <section className="store-side-picks">
      <h2>More to explore</h2>
      {products.slice(-3).map((product) => (
        <button type="button" key={product.id} onClick={() => onProductClick(product)}>
          <img src={product.image} alt="" loading="lazy" />
          <span><strong>{product.name}</strong><small>{formatPrice(product.price)}</small></span>
          <ArrowRight size={13} />
        </button>
      ))}
    </section>
  );
}

function SavedItemsPanel({ wishlistItems, onProductClick, formatPrice }) {
  return (
    <section className="store-side-picks store-side-saved">
      <div className="store-side-panel-title">
        <h2>Your wishlist</h2>
        <TransitionLink to="/favorites" aria-label="View your wishlist">View all</TransitionLink>
      </div>
      <div className={`store-side-pick-list${wishlistItems.length > 4 ? " is-scrollable" : ""}`}>
        {wishlistItems.map((product) => (
          <button type="button" key={product.id} onClick={() => onProductClick(product)}>
            <img src={product.image} alt="" loading="lazy" />
            <span>
              <strong>{product.name}</strong>
              <small>{formatPrice(product.price)}</small>
            </span>
            <ArrowRight size={13} />
          </button>
        ))}
      </div>
    </section>
  );
}

function CartPanel({ cartItems, isLoading, formatPrice, updateQuantity, removeFromCart, merged = false }) {
  const subtotal = cartItems.reduce(
    (sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 0),
    0,
  );

  return (
    <section className={`store-side-cart${merged ? " is-merged" : ""}`} aria-labelledby="store-side-cart-title">
      <div className="store-side-panel-title">
        <h2 id="store-side-cart-title"><ShoppingCart size={15} /> Your cart</h2>
        {!isLoading && cartItems.length > 0 && <span className="store-side-count">{cartItems.length}</span>}
      </div>
      {isLoading ? (
        <p className="store-side-cart-message" role="status">Loading your cart…</p>
      ) : cartItems.length > 0 ? (
        <>
          <div className={`store-side-cart-items${cartItems.length > 4 ? " is-scrollable" : ""}`}>
            {cartItems.map((item, index) => {
              const quantity = Number(item.quantity) || 0;
              const color = item.selectedColor || item.selected_color || "Default";
              return (
                <div className="store-side-cart-item" key={`${item.id}-${item.selectedColor || item.selected_color || "default"}-${index}`}>
                  <img className="store-side-cart-image" src={item.image} alt="" loading="lazy" />
                  <div className="store-side-cart-item-copy">
                    <strong>{item.name}</strong>
                    <small>{formatPrice(item.price)} each</small>
                    <div className="store-side-cart-quantity" role="group" aria-label={`Quantity for ${item.name}`}>
                      <button type="button" aria-label={quantity === 1 ? `Remove ${item.name} from cart` : `Decrease quantity of ${item.name}`} onClick={() => quantity === 1 ? removeFromCart(item.id, color) : updateQuantity(item.id, color, -1)}>
                        <Minus size={11} />
                      </button>
                      <span aria-live="polite">{quantity}</span>
                      <button type="button" aria-label={`Increase quantity of ${item.name}`} onClick={() => updateQuantity(item.id, color, 1)}>
                        <Plus size={11} />
                      </button>
                    </div>
                  </div>
                  <b>{formatPrice((Number(item.price) || 0) * quantity)}</b>
                </div>
              );
            })}
          </div>
          <div className="store-side-cart-total"><span>Items total</span><strong>{formatPrice(subtotal)}</strong></div>
          <TransitionLink className="store-side-cart-link" to="/cart">View cart <ArrowRight size={14} /></TransitionLink>
        </>
      ) : (
        <div className="store-side-cart-empty">
          <PackageOpen size={20} />
          <span>Your cart is empty</span>
          <TransitionLink to="/shop">Browse parts <ArrowRight size={13} /></TransitionLink>
        </div>
      )}
      {cartItems.length > 0 && <p className="store-side-cart-note">Items total only. Shipping and other fees are added at checkout.</p>}
    </section>
  );
}

export default function StoreSidePanel({ products = [], onProductClick }) {
  const { formatPrice } = useSettings();
  const { user } = useUser();
  const { cartItems = [], isCartLoading = false, updateQuantity, removeFromCart } = useCart();
  const { wishlistItems = [] } = useWishlist();
  const signedIn = Boolean(user);
  const distinctCartItems = cartItems.length;
  const hasCart = distinctCartItems > 0;
  const mergePanels = signedIn && hasCart && distinctCartItems > 5;
  const savedItems = Array.isArray(wishlistItems) ? wishlistItems : [];

  return (
    <aside className={`store-side-panel${mergePanels ? " has-merged-cart" : ""}`} aria-label="Your shopping shortcuts">
      {signedIn ? (
        <>
          {hasCart ? (
            <CartPanel cartItems={cartItems} isLoading={isCartLoading} formatPrice={formatPrice} updateQuantity={updateQuantity} removeFromCart={removeFromCart} merged={mergePanels} />
          ) : savedItems.length > 0 ? (
            <SavedItemsPanel wishlistItems={savedItems} onProductClick={onProductClick} formatPrice={formatPrice} />
          ) : (
            <CartPanel cartItems={cartItems} isLoading={isCartLoading} formatPrice={formatPrice} updateQuantity={updateQuantity} removeFromCart={removeFromCart} />
          )}
          {!mergePanels && <MostSoldPanel products={products} onProductClick={onProductClick} formatPrice={formatPrice} />}
        </>
      ) : (
        <>
          <section className="store-side-categories">
            <span className="store-eyebrow">Find your parts</span>
            <h2>Shop by category</h2>
            {getCatalogCategories(products).map((category) => (
              <TransitionLink key={category.name} to={`/shop?category=${encodeURIComponent(category.name)}`}>
                <span>{category.name}</span><small>{category.count}</small><ArrowRight size={13} />
              </TransitionLink>
            ))}
          </section>
          <ExplorePanel products={products} onProductClick={onProductClick} formatPrice={formatPrice} />
        </>
      )}
      <section className="store-side-pickup">
        <MapPin size={21} />
        <h2>Order online.<br />Pick up nearby.</h2>
        <p>Choose your collection point at checkout.</p>
        <TransitionLink to="/locations">Find a pickup location <ArrowRight size={14} /></TransitionLink>
      </section>
    </aside>
  );
}
