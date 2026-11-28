import { useEffect, useId, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, GitCompareArrows, ImageOff } from 'lucide-react';
import { useComparison } from '../hooks/useComparison';
import { useSettings } from '../hooks/useSettings';
import { readStoredJson } from '../utils/browserStorage';

function RecentProductCard({ product, onProductClick }) {
  const [imageFailed, setImageFailed] = useState(false);
  const { formatPrice } = useSettings();
  const { addToCompare, removeFromCompare, isInCompare, compareList } = useComparison();
  const inCompare = isInCompare(product.id);
  const compareFull = compareList.length >= 3 && !inCompare;
  const discount = parseInt(product.discount_percent, 10) || 0;
  const saleActive = discount > 0 && (!product.sale_ends_at || new Date(product.sale_ends_at) > new Date());
  const price = Number(product.price) || 0;

  return (
    <article className="store-recent-card">
      <button type="button" className="store-recent-image" onClick={() => onProductClick(product)} aria-label={`View ${product.name}`}>
        {imageFailed || !product.image
          ? <ImageOff size={22} aria-hidden="true" />
          : <img src={product.image} alt={product.name} loading="lazy" onError={() => setImageFailed(true)} />}
      </button>
      <div className="store-recent-info">
        <span className="store-recent-category">{product.category || 'Components & tools'}</span>
        <h3><button type="button" onClick={() => onProductClick(product)} title={product.name}>{product.name}</button></h3>
        <div className="store-recent-price">
          <strong>{formatPrice(saleActive ? price * (1 - discount / 100) : price)}</strong>
          {saleActive && <del>{formatPrice(price)}</del>}
        </div>
        <button
          type="button"
          className={`store-recent-compare ${inCompare ? 'active' : ''}`}
          aria-label={`${inCompare ? 'Remove' : 'Compare'} ${product.name}${inCompare ? ' from comparison' : ''}`}
          aria-pressed={inCompare}
          disabled={compareFull}
          title={compareFull ? 'Compare up to three products. Remove one to add another.' : undefined}
          onClick={() => inCompare ? removeFromCompare(product.id) : addToCompare(product)}
        >
          <GitCompareArrows size={13} />
          {inCompare ? 'Comparing' : 'Compare'}
        </button>
      </div>
    </article>
  );
}

export default function RecentlyViewedProducts({ products = [], onProductClick }) {
  const scrollRef = useRef(null);
  const rowId = useId();
  const headingId = useId();
  const [navigation, setNavigation] = useState({ previous: false, next: false });
  const recentIds = [...new Set(readStoredJson('ehub_recent_views', []).map(String))];
  const productsById = new Map(products.map(product => [String(product.id), product]));
  const recentProducts = recentIds.map(id => productsById.get(id)).filter(Boolean).slice(0, 20);

  useEffect(() => {
    const row = scrollRef.current;
    if (!row) return undefined;
    const updateNavigation = () => setNavigation({
      previous: row.scrollLeft > 2,
      next: row.scrollLeft + row.clientWidth < row.scrollWidth - 2,
    });
    const observer = new ResizeObserver(updateNavigation);
    observer.observe(row);
    row.addEventListener('scroll', updateNavigation, { passive: true });
    return () => {
      observer.disconnect();
      row.removeEventListener('scroll', updateNavigation);
    };
  }, [recentProducts.length]);

  if (!recentProducts.length) return null;

  const scroll = direction => {
    const row = scrollRef.current;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row?.scrollBy({ left: direction * row.clientWidth, behavior: reducedMotion ? 'instant' : 'smooth' });
  };

  return (
    <section className="recently-viewed-container store-recent" aria-labelledby={headingId}>
      <div className="store-recent-heading">
        <div>
          <h2 id={headingId}>Recently viewed</h2>
          <p>Pick up where you left off.</p>
        </div>
        <div className="store-recent-navigation">
          <button type="button" aria-label="Previous recently viewed products" aria-controls={rowId} disabled={!navigation.previous} onClick={() => scroll(-1)}><ChevronLeft size={17} /></button>
          <button type="button" aria-label="Next recently viewed products" aria-controls={rowId} disabled={!navigation.next} onClick={() => scroll(1)}><ChevronRight size={17} /></button>
        </div>
      </div>
      <div className="store-recent-row" id={rowId} ref={scrollRef}>
        {recentProducts.map(product => <RecentProductCard key={product.id} product={product} onProductClick={onProductClick} />)}
      </div>
    </section>
  );
}
