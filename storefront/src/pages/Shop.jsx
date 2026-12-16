import React, { useState, useMemo, useEffect } from 'react';
import { useResettablePagination } from '../hooks/useResettablePagination';
import ProductCard from '../components/ProductCard';
import FilterPanel from '../components/FilterPanel';
import ProductSkeleton from '../components/ProductSkeleton';
import { Filter as FilterIcon } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useSettings } from '../hooks/useSettings';
import { catalogPageSize } from '../utils/storefrontConfig';
import {
  normalizeSearchText,
  isFuzzyPartMatch,
  applySynonymsToQuery,
} from '../utils/searchUtils';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

export default function Shop({ products, onProductClick, searchQuery, loading }) {
  const { siteSettings } = useSettings();
  const itemsPerPage = catalogPageSize(siteSettings?.defaultItemsPerPage);
  const [searchParams] = useSearchParams();
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [sortBy, setSortBy] = useState('new');
  const [categories, setCategories] = useState([]);
  const [priceDraft, setLocalPrice] = useState(null);
  const [filterState, setFilterState] = useState({
    categories: searchParams.get('category') ? [searchParams.get('category')] : [],
    minPrice: 0,
    maxPrice: null, // Derive the default from the loaded products
    minRating: 0,
    minDiscount: 0,
    inStockOnly: false
  });

  // Find the maximum price among all products precisely
  const maxPriceInRange = useMemo(() => {
    if (products.length === 0) return 1000;
    const prices = products.map(p => {
      const rawPrice = String(p.price || '0').replace(/[^0-9.]/g, '');
      return parseFloat(rawPrice) || 0;
    });
    return Math.max(...prices, 1); // Ensure at least 1 to avoid slider errors
  }, [products]);

  const filters = useMemo(() => ({ ...filterState, maxPrice: filterState.maxPrice ?? maxPriceInRange }), [filterState, maxPriceInRange]);
  const localPrice = priceDraft ?? filters.maxPrice;
  const setFilters = (update) => {
    setFilterState(previous => {
      const current = { ...previous, maxPrice: previous.maxPrice ?? maxPriceInRange };
      return typeof update === 'function' ? update(current) : update;
    });
    setLocalPrice(null);
  };

  const effectiveSearch = useMemo(
    () => applySynonymsToQuery(searchQuery).toLowerCase().trim(),
    [searchQuery],
  );

  const filterKey = JSON.stringify([filters, effectiveSearch, itemsPerPage]);
  const [visibleCount, showMore] = useResettablePagination(filterKey, itemsPerPage);

  // Fetch categories from API
  useEffect(() => {
    const fetchCategories = async () => {
      try {
        const res = await fetch(`${API_BASE}/get_categories.php`);
        const result = await res.json();
        if (result.success) {
          setCategories(result.data || []);
        }
      } catch (err) {
        console.error('Failed to load categories:', err);
      }
    };
    fetchCategories();
  }, []);

  // Dynamically extract categories from the product list and API
  const availableCategories = useMemo(() => {
    const apiCategories = categories.filter(c => c.is_active).map(c => c.name);
    return Array.from(apiCategories).sort();
  }, [categories]);

  const filteredProducts = useMemo(() => {
    const filtered = products.filter(p => {
      const query = effectiveSearch;
      const normalizedQuery = normalizeSearchText(query);
      const name = String(p.name || '').toLowerCase();
      const category = String(p.category || 'Uncategorized').toLowerCase();
      const code = String(p.product_code || '').toLowerCase();

      // Convert specs object to searchable string
      const specsObj = p.specs || {};
      const specsString = Object.values(specsObj).join(' ').toLowerCase();

      const exactMatch = !query || name.includes(query) || category.includes(query) || code.includes(query) || specsString.includes(query);
      const fuzzyMatch = !exactMatch && (
        isFuzzyPartMatch(normalizedQuery, name) ||
        isFuzzyPartMatch(normalizedQuery, code) ||
        isFuzzyPartMatch(normalizedQuery, category) ||
        isFuzzyPartMatch(normalizedQuery, specsString)
      );
      const matchSearch = exactMatch || fuzzyMatch;
      
      const matchCategory = filters.categories.length === 0 || 
                            filters.categories.map(c => c.toLowerCase()).includes(category);
      
      const rawPrice = String(p.price || '0').replace(/[^0-9.]/g, '');
      const itemPrice = parseFloat(rawPrice) || 0;
      const matchPrice = itemPrice >= filters.minPrice && itemPrice <= (Number(filters.maxPrice) || Infinity);
      
      const itemRating = parseFloat(p.rating) || 0;
      const matchRating = itemRating >= filters.minRating;

      const getStock = (item) => Number(item.stock_quantity || 0);
      const matchStock = !filters.inStockOnly || getStock(p) > 0;

      const itemDiscount = parseInt(p.discount_percent) || 0;
      const matchDiscount = itemDiscount >= filters.minDiscount;

      return matchSearch && matchCategory && matchPrice && matchRating && matchDiscount && matchStock;
    });
    return filtered;
  }, [filters, effectiveSearch, products]);

  const sortedProducts = useMemo(() => {
    const list = [...filteredProducts];
    const getPrice = (p) => parseFloat(String(p.price || '0').replace(/[^0-9.]/g, '')) || 0;
    const getStock = (p) => Number(p.stock_quantity || 0);
    const getSold = (p) => Number(p.total_sold || p.sold || 0);
    const getCreated = (p) => new Date(p.created_at || p.updated_at || 0).getTime() || 0;

    switch (sortBy) {
      case 'price_low':
        list.sort((a, b) => getPrice(a) - getPrice(b));
        break;
      case 'price_high':
        list.sort((a, b) => getPrice(b) - getPrice(a));
        break;
      case 'rating':
        list.sort((a, b) => (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0));
        break;
      case 'new':
        list.sort((a, b) => getCreated(b) - getCreated(a));
        break;
      case 'stock_low':
        list.sort((a, b) => getStock(a) - getStock(b));
        break;
      case 'best_selling':
        list.sort((a, b) => getSold(b) - getSold(a));
        break;
      default:
        break;
    }
    return list;
  }, [filteredProducts, sortBy]);

  const displayedProducts = useMemo(() => {
    return sortedProducts.slice(0, visibleCount);
  }, [sortedProducts, visibleCount]);

  const popularFallback = useMemo(() => {
    const list = [...products];
    list.sort((a, b) => Number(b.total_sold || b.sold || 0) - Number(a.total_sold || a.sold || 0));
    return list.slice(0, 6);
  }, [products]);

  const resetFilters = () => {
    setFilters({
      categories: [],
      minPrice: 0,
      maxPrice: maxPriceInRange,
      minRating: 0,
      minDiscount: 0,
      inStockOnly: false
    });
    setLocalPrice(maxPriceInRange);
  };

  const activeFilterCount = filters.categories.length +
    (filters.minPrice > 0 ? 1 : 0) +
    (filters.maxPrice < maxPriceInRange ? 1 : 0) +
    (filters.minRating > 0 ? 1 : 0) +
    (filters.minDiscount > 0 ? 1 : 0) +
    (filters.inStockOnly ? 1 : 0);

  const formatCount = loading ? '—' : filteredProducts.length;

  return (
    <div className="shop-page-redesign">
      <div className="shop-page-shell">
        <aside className="shop-filter-rail custom-scrollbar">
          <div className="shop-filter-rail-head">
            <div>
              <h2>Filters</h2>
            </div>
            {activeFilterCount > 0 && (
              <button type="button" className="shop-clear-link" onClick={resetFilters}>Clear</button>
            )}
          </div>
          <FilterPanel
            filters={filters}
            setFilters={setFilters}
            onReset={resetFilters}
            categories={availableCategories}
            maxRange={maxPriceInRange}
            priceValue={localPrice}
            onPriceChange={setLocalPrice}
          />
        </aside>

        <main className="shop-results">
          <header className="shop-results-header">
            <div className="shop-results-heading">
              <span className="shop-eyebrow">ElectroCom Store</span>
              <div className="shop-title-row">
                <h1>{effectiveSearch ? `Results for “${searchQuery}”` : 'Shop All'}</h1>
                <span className="shop-count-pill">{formatCount} products</span>
              </div>
              <p>Find the right components faster with focused filters and a clean product grid.</p>
            </div>

            <div className="shop-toolbar-actions">
              <button
                type="button"
                className="shop-mobile-filter-button"
                onClick={() => setShowMobileFilters(true)}
              >
                <FilterIcon size={17} />
                Filters{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ''}
              </button>
              <label className="shop-sort-control">
                <span>Sort by</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  aria-label="Sort products"
                >
                  <option value="featured">Featured</option>
                  <option value="best_selling">Best Selling</option>
                  <option value="new">New Arrivals</option>
                  <option value="rating">Highest Rated</option>
                  <option value="price_low">Price: Low to High</option>
                  <option value="price_high">Price: High to Low</option>
                  <option value="stock_low">Low Stock First</option>
                </select>
              </label>
            </div>
          </header>

          {availableCategories.length > 0 && (
            <div className="shop-category-strip" aria-label="Product categories">
              <button
                type="button"
                className={`shop-category-chip ${filters.categories.length === 0 ? 'active' : ''}`}
                onClick={() => setFilters(f => ({ ...f, categories: [] }))}
              >
                All
              </button>
              {availableCategories.slice(0, 10).map((cat) => (
                <button
                  type="button"
                  key={cat}
                  className={`shop-category-chip ${filters.categories.includes(cat) ? 'active' : ''}`}
                  onClick={() => setFilters(f => ({
                    ...f,
                    categories: f.categories.includes(cat) ? f.categories.filter(c => c !== cat) : [...f.categories, cat]
                  }))}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {activeFilterCount > 0 && (
            <div className="shop-active-filters">
              <span>Active:</span>
              {filters.categories.map(cat => (
                <button key={cat} type="button" onClick={() => setFilters(f => ({ ...f, categories: f.categories.filter(c => c !== cat) }))}>
                  {cat} ×
                </button>
              ))}
              {filters.minRating > 0 && <button type="button" onClick={() => setFilters(f => ({ ...f, minRating: 0 }))}>★ {filters.minRating}+ ×</button>}
              {filters.minDiscount > 0 && <button type="button" onClick={() => setFilters(f => ({ ...f, minDiscount: 0 }))}>{filters.minDiscount}%+ off ×</button>}
              {filters.inStockOnly && <button type="button" onClick={() => setFilters(f => ({ ...f, inStockOnly: false }))}>In stock ×</button>}
              {(filters.minPrice > 0 || filters.maxPrice < maxPriceInRange) && <button type="button" onClick={() => setFilters(f => ({ ...f, minPrice: 0, maxPrice: maxPriceInRange }))}>Price range ×</button>}
            </div>
          )}

          {loading ? (
            <div className="product-grid shop-product-grid">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => <ProductSkeleton key={i} />)}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="shop-empty-state card glass">
              <div className="shop-empty-icon"><FilterIcon size={25} /></div>
              <span className="shop-eyebrow">Nothing matched</span>
              <h3>No products found</h3>
              <p>Try removing a filter or searching with a shorter keyword.</p>
              <button type="button" className="btn-primary" onClick={resetFilters}>Clear all filters</button>
              {popularFallback.length > 0 && (
                <div className="shop-fallback-section">
                  <div className="shop-fallback-title">Popular picks</div>
                  <div className="product-grid shop-product-grid">
                    {popularFallback.map((p) => (
                      <ProductCard key={p.id} {...p} onClick={() => onProductClick(p)} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="product-grid shop-product-grid">
              {displayedProducts.map((p, idx) => (
                <div
                  key={p.id}
                  className="shop-product-item animate-slide-up"
                  style={{ animationDelay: `${idx * 0.035}s`, animationFillMode: 'both' }}
                >
                  <ProductCard
                    id={p.id}
                    name={p.name}
                    category={p.category}
                    price={p.price}
                    shipping_fee_cents={p.shipping_fee_cents}
                    image={p.image}
                    rating={p.rating}
                    discount_percent={p.discount_percent}
                    sale_ends_at={p.sale_ends_at}
                    stock_quantity={p.stock_quantity}
                    status={p.status}
                    description={p.description}
                    product_code={p.product_code}
                    specs={p.specs}
                    onClick={() => onProductClick(p)}
                  />
                </div>
              ))}
            </div>
          )}

          {!loading && visibleCount < sortedProducts.length && (
            <div className="shop-load-more">
              <div>
                <strong>Showing {displayedProducts.length} of {sortedProducts.length}</strong>
                <span>More products are waiting below.</span>
              </div>
              <button type="button" className="btn-primary" onClick={showMore}>
                View more
              </button>
            </div>
          )}
        </main>
      </div>

      <div className={`mobile-filter-drawer ${showMobileFilters ? 'active' : ''}`}>
        <div className="mobile-filter-backdrop" onClick={() => setShowMobileFilters(false)}></div>
        <div className="mobile-filter-content shop-mobile-filter-sheet">
          <div className="shop-mobile-sheet-head">
            <div><span className="shop-eyebrow">Refine results</span><h2>Filters</h2></div>
            <button type="button" onClick={() => setShowMobileFilters(false)} aria-label="Close filters">×</button>
          </div>
          <FilterPanel
            filters={filters}
            setFilters={setFilters}
            onReset={resetFilters}
            categories={availableCategories}
            isMobile={true}
            onClose={() => setShowMobileFilters(false)}
            maxRange={maxPriceInRange}
            priceValue={localPrice}
            onPriceChange={setLocalPrice}
          />
        </div>
      </div>
    </div>
  );
}
