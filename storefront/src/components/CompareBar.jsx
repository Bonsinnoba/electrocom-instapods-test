import { X, GitCompareArrows } from 'lucide-react';
import { useComparison } from '../hooks/useComparison';

export default function CompareBar() {
  const { compareList, removeFromCompare, clearCompare, openModal, isModalOpen } = useComparison();
  if (!compareList.length || isModalOpen) return null;

  return (
    <aside className="store-compare-bar" aria-label="Selected products for comparison">
      <div className="store-compare-bar-count"><GitCompareArrows size={18} /><span>{compareList.length} / 3 <small>selected</small></span></div>
      <div className="store-compare-bar-products">
        {compareList.map(product => (
          <div className="store-compare-chip" key={product.id}>
            <img src={product.image} alt="" />
            <span title={product.name}>{product.name}</span>
            <button type="button" aria-label={`Remove ${product.name} from comparison`} onClick={() => removeFromCompare(product.id)}><X size={13} /></button>
          </div>
        ))}
      </div>
      <div className="store-compare-bar-actions">
        <button type="button" className="store-compare-clear" onClick={clearCompare}>Clear</button>
        <button type="button" className="store-compare-open" onClick={openModal} disabled={compareList.length < 2}>Compare <span>({compareList.length})</span></button>
      </div>
    </aside>
  );
}
