import {Truck} from 'lucide-react';
import {useSettings} from '../hooks/useSettings';

export default function ItemShippingBadge({cents}) {
  const {formatPrice}=useSettings();
  const known=cents!==null&&cents!==undefined&&Number.isInteger(Number(cents))&&Number(cents)>=0;
  const label=!known?'Shipping shown at checkout':Number(cents)===0?'Free item shipping':`${formatPrice(Number(cents)/100)} shipping / unit`;
  return <span className={`store-item-shipping${known&&Number(cents)===0?' is-free':''}`} title="Per-unit item fee. The delivery-zone or pickup-location base fee is added at checkout."><Truck size={13} aria-hidden="true"/>{label}</span>;
}
