import { useEffect, useState } from 'react';
import { HeartOff, LogIn, SearchX, Grid, List } from 'lucide-react';
import ProductCard from '../components/ProductCard';
import { StorePageHeader, StoreEmptyState } from '../components/StorePage';
import TransitionLink from '../components/TransitionLink';
import { useWishlist } from '../hooks/useWishlist';
import { useUser } from '../hooks/useUser';

export default function Favorites({ products = [], onProductClick, searchQuery = '' }) {
  const { wishlistItems, toggleWishlist } = useWishlist();
  const { user, openAuthModal } = useUser();
  const [viewMode, setViewMode] = useState(() => {
    try { return localStorage.getItem('favoritesViewMode') === 'list' ? 'list' : 'grid'; }
    catch { return 'grid'; }
  });
  useEffect(() => {
    try { localStorage.setItem('favoritesViewMode', viewMode); } catch { /* Optional preference. */ }
  }, [viewMode]);
  const catalog = new Map(products.map(product => [String(product.id), product]));
  const items = (Array.isArray(wishlistItems) ? wishlistItems : []).map(saved => ({ ...saved, ...catalog.get(String(saved.id)) }));
  const query = searchQuery.trim().toLowerCase();
  const filtered = items.filter(item => !query || `${item.name || ''} ${item.product_code || ''}`.toLowerCase().includes(query));

  return <div className="store-favorites-page">
    <StorePageHeader title="Your wishlist" description="Keep the parts you’re considering in one place.">
      <TransitionLink to="/shop" className="store-page-text-link">Continue shopping →</TransitionLink>
    </StorePageHeader>
    {!user ? <StoreEmptyState icon={<LogIn size={26} />} title="Your next project starts here" description="Sign in to save products and find your wishlist on any device." action="Sign in to your wishlist" onAction={() => openAuthModal('signin')} />
      : !items.length ? <StoreEmptyState icon={<HeartOff size={26} />} title="A little inspiration for later" description="Tap the heart on a product to save it here." action="Explore the shop" to="/shop" />
        : <>
          <div className="store-favorites-toolbar"><span>{filtered.length} saved {filtered.length === 1 ? 'product' : 'products'}</span><div className="store-view-toggle" aria-label="Wishlist layout">{[['grid', Grid], ['list', List]].map(([mode, Icon]) => <button key={mode} type="button" onClick={() => setViewMode(mode)} aria-label={`${mode === 'grid' ? 'Grid' : 'List'} view`} aria-pressed={viewMode === mode}><Icon size={16} /></button>)}</div></div>
          {!filtered.length ? <StoreEmptyState icon={<SearchX size={26} />} title="No saved products match" description={`Try another name or part number for “${searchQuery}”.`} />
            : <div className={`store-favorites-products ${viewMode === 'list' ? 'is-list' : ''}`}>{filtered.map(product => <ProductCard key={product.id} {...product} onClick={() => onProductClick?.(product)} onRemove={() => toggleWishlist(product)} viewMode={viewMode} />)}</div>}
        </>}
  </div>;
}
