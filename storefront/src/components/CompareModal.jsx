import { useEffect, useId, useRef, useState } from 'react';
import { X, ShoppingCart, Star, ArrowLeft } from 'lucide-react';
import { useComparison } from '../hooks/useComparison';
import { useSettings } from '../hooks/useSettings';
import { useCart } from '../hooks/useCart';
import { useUser } from '../hooks/useUser';
import { useNotifications } from '../hooks/useNotifications';
import { comparisonDetails, comparisonRows } from '../utils/productComparison';
import './comparison.css';

export default function CompareModal() {
  const { compareList, removeFromCompare, clearCompare, isModalOpen, closeModal } = useComparison();
  const { formatPrice } = useSettings();
  const { addToCart } = useCart();
  const { user, openAuthModal } = useUser();
  const { addToast } = useNotifications();
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const dialogRef = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  const visible = isModalOpen && compareList.length > 0;

  useEffect(() => {
    if (!visible) return undefined;
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [visible]);

  if (!visible) return null;
  const details = compareList.map(product => comparisonDetails(product));
  const rows = comparisonRows(details, formatPrice).filter(row => !differencesOnly || row.different);

  const handleRemove = id => {
    if (compareList.length === 1) closeModal();
    removeFromCompare(id);
  };

  const handleAddToCart = item => {
    if (item.unavailable) return;
    if (!user) {
      closeModal();
      openAuthModal('signin');
      return;
    }
    addToCart({ ...item.product, price: item.effectivePrice, original_price: item.price });
    addToast(`${item.product.name} added to cart`, 'success');
  };

  return (
    <dialog
      ref={dialogRef}
      className="store-compare-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={event => { event.preventDefault(); closeModal(); }}
      onClick={event => { if (event.target === event.currentTarget) closeModal(); }}
    >
      <div className="store-compare-content">
        <header className="store-compare-header">
          <div>
            <span className="store-compare-eyebrow">SIDE BY SIDE</span>
            <h2 id={titleId}>Compare products <span>{compareList.length} of 3</span></h2>
            <p id={descriptionId}>Take a closer look and choose the right part for your project.</p>
          </div>
          <button type="button" className="store-compare-close" aria-label="Close comparison" onClick={closeModal} autoFocus><X size={20} /></button>
        </header>
        <div className="store-compare-toolbar">
          <label><input type="checkbox" checked={differencesOnly} onChange={event => setDifferencesOnly(event.target.checked)} /> Differences only</label>
          <button type="button" onClick={clearCompare}>Clear all</button>
        </div>
        <div className="store-compare-scroll" tabIndex={0} role="region" aria-label="Product comparison table. Scroll horizontally to see all products.">
          <table className="store-compare-table" style={{ '--compare-columns': details.length }}>
            <caption>Product features and specifications</caption>
            <colgroup><col className="store-compare-label-column" />{details.map(item => <col key={item.product.id} />)}</colgroup>
            <thead>
              <tr>
                <th scope="col" className="store-compare-corner">Your selection</th>
                {details.map(({ product }) => (
                  <th scope="col" key={product.id}>
                    <div className="store-compare-product">
                      <button type="button" className="store-compare-remove" aria-label={`Remove ${product.name} from comparison`} onClick={() => handleRemove(product.id)}><X size={14} /></button>
                      <div className="store-compare-photo"><img src={product.image} alt={product.name} /></div>
                      <span className="store-compare-category">{product.category || 'Components & tools'}</span>
                      <h3>{product.name}</h3>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.key} className={row.different ? 'has-differences' : ''}>
                  <th scope="row">{row.label}</th>
                  {details.map((item, index) => (
                    <td key={item.product.id}>
                      {row.key === 'price' ? <div className="store-compare-price"><strong>{row.values[index]}</strong>{item.discount > 0 && <del>{formatPrice(item.price)}</del>}</div>
                        : row.key === 'rating' ? <span className="store-compare-rating">{item.rating > 0 && <Star size={13} fill="currentColor" />}{row.values[index]}</span>
                          : row.key === 'stock' ? <span className={`store-compare-stock ${item.unavailable ? 'unavailable' : ''}`}>{row.values[index]}</span>
                            : row.values[index]}
                    </td>
                  ))}
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={details.length + 1} className="store-compare-no-differences">These products share the same listed features. Turn off “Differences only” to see them all.</td></tr>}
              <tr className="store-compare-cart-row">
                <th scope="row">Ready to choose?</th>
                {details.map(item => <td key={item.product.id}><button type="button" className="store-compare-add" disabled={item.unavailable} onClick={() => handleAddToCart(item)} aria-label={`Add ${item.product.name} to cart`}><ShoppingCart size={15} />{item.unavailable ? 'Out of stock' : 'Add to cart'}</button></td>)}
              </tr>
            </tbody>
          </table>
        </div>
        <footer className="store-compare-footer">
          <button type="button" onClick={closeModal}><ArrowLeft size={14} /> Keep browsing</button>
          <span>{compareList.length < 2 ? 'Add another product to compare.' : 'Compare up to 3 products at a time.'}</span>
        </footer>
      </div>
    </dialog>
  );
}
