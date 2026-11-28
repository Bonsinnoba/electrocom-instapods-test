import { useId, useState } from 'react';
import { ChevronDown, RotateCcw, Star } from 'lucide-react';

function FilterSection({ title, children }) {
  return (
    <fieldset className="store-filter-section">
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}

export default function FilterPanel({
  filters, setFilters, onReset, isMobile, onClose, categories = [],
  maxRange = 1000, priceValue, onPriceChange,
}) {
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const categoryListId = useId();
  const currentMax = priceValue !== undefined ? priceValue : filters.maxPrice;

  const commitPrice = () => {
    const value = currentMax === '' ? maxRange : Number(currentMax);
    onPriceChange?.(value);
    setFilters(previous => ({ ...previous, maxPrice: value }));
  };

  return (
    <div className={`filter-panel store-filter-form ${isMobile ? 'mobile' : ''}`}>
      <FilterSection title="Category">
        <button
          type="button"
          className="store-filter-disclosure"
          aria-expanded={categoriesOpen}
          aria-controls={categoryListId}
          onClick={() => setCategoriesOpen(open => !open)}
        >
          <span>{filters.categories.length ? `${filters.categories.length} selected` : 'Select categories'}</span>
          <ChevronDown size={15} />
        </button>
        {categoriesOpen && (
          <div className="store-filter-options" id={categoryListId}>
            {categories.map(category => (
              <label className="store-filter-choice" key={category}>
                <input
                  type="checkbox"
                  checked={filters.categories.includes(category)}
                  onChange={() => setFilters(previous => ({
                    ...previous,
                    categories: previous.categories.includes(category)
                      ? previous.categories.filter(item => item !== category)
                      : [...previous.categories, category],
                  }))}
                />
                <span>{category}</span>
              </label>
            ))}
          </div>
        )}
      </FilterSection>

      <FilterSection title="Price range">
        <div className="filter-price-fields">
          <div>
            <span>Min</span>
            <input
              type="number"
              className="filter-price-input"
              aria-label="Minimum price"
              min="0"
              max={maxRange}
              value={filters.minPrice}
              onChange={event => setFilters(previous => ({
                ...previous,
                minPrice: Math.max(0, Number(event.target.value)),
              }))}
            />
          </div>
          <div>
            <span>Max</span>
            <input
              type="number"
              className="filter-price-input"
              aria-label="Maximum price"
              min="0"
              max={maxRange}
              value={currentMax}
              onChange={event => onPriceChange?.(event.target.value === ''
                ? '' : Math.max(0, Math.min(Number(event.target.value), maxRange)))}
              onBlur={commitPrice}
              onKeyDown={event => { if (event.key === 'Enter') commitPrice(); }}
            />
          </div>
        </div>
        <input
          type="range"
          className="filter-range-slider"
          aria-label="Maximum price slider"
          min="0"
          max={maxRange}
          step="1"
          value={currentMax === '' ? maxRange : currentMax}
          onChange={event => onPriceChange?.(Number(event.target.value))}
          onPointerUp={commitPrice}
          onKeyUp={commitPrice}
        />
        <div className="store-filter-range-labels"><span>GH₵0</span><span>GH₵{maxRange}</span></div>
      </FilterSection>

      <FilterSection title="Minimum rating">
        <div className="store-filter-stars">
          {[1, 2, 3, 4, 5].map(star => (
            <button
              key={star}
              type="button"
              className={`rating-btn ${filters.minRating >= star ? 'active' : ''}`}
              aria-label={`${star} stars and up`}
              aria-pressed={filters.minRating === star}
              onClick={() => setFilters(previous => ({ ...previous, minRating: star }))}
            >
              <Star size={17} fill={filters.minRating >= star ? 'currentColor' : 'none'} />
            </button>
          ))}
          <span>{filters.minRating ? `${filters.minRating}+` : 'Any'}</span>
        </div>
      </FilterSection>

      <FilterSection title="Minimum discount">
        <div className="store-filter-select">
          <select
            aria-label="Minimum discount"
            value={filters.minDiscount}
            onChange={event => setFilters(previous => ({ ...previous, minDiscount: Number(event.target.value) }))}
          >
            {[0, 10, 20, 30, 50].map(discount => (
              <option value={discount} key={discount}>{discount ? `${discount}% or more` : 'All discounts'}</option>
            ))}
          </select>
          <ChevronDown size={15} aria-hidden="true" />
        </div>
      </FilterSection>

      <FilterSection title="Availability">
        <label className="store-filter-choice">
          <input
            type="checkbox"
            checked={filters.inStockOnly}
            onChange={event => setFilters(previous => ({ ...previous, inStockOnly: event.target.checked }))}
          />
          <span>In-stock items only</span>
        </label>
      </FilterSection>

      <div className="store-filter-actions">
        <button type="button" className="btn-secondary" onClick={() => { onReset(); setCategoriesOpen(false); }}>
          <RotateCcw size={14} /> Reset
        </button>
        {isMobile && <button type="button" className="btn-primary" onClick={onClose}>Apply Filters</button>}
      </div>
    </div>
  );
}
