import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import TransitionLink from './TransitionLink';
import './collection-gallery.css';

function GalleryVideo({ src, playing }) {
  const videoRef = useRef(null);
  useEffect(() => {
    if (playing) videoRef.current.play().catch(() => {});
    else videoRef.current.pause();
  }, [playing]);
  return <video ref={videoRef} src={src} muted loop playsInline preload="metadata" />;
}

export default function CollectionGallery({ slides, title = 'Explore the collection' }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 1024px)').matches);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const indexFor = position => ((position % slides.length) + slides.length) % slides.length;
  const index = slides.length ? indexFor(activeIndex) : 0;

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1024px)');
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => setReducedMotion(media.matches);
    const updateVisibility = () => setHidden(document.hidden);
    media.addEventListener('change', updateMotion);
    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      media.removeEventListener('change', updateMotion);
      document.removeEventListener('visibilitychange', updateVisibility);
    };
  }, []);

  useEffect(() => {
    if (slides.length < 2 || reducedMotion || hovered || focused || hidden) return undefined;
    const timer = setTimeout(() => setActiveIndex(previous => previous + 1), 5000);
    return () => clearTimeout(timer);
  }, [activeIndex, slides.length, reducedMotion, hovered, focused, hidden]);

  if (!slides.length) return null;
  const selectSlide = selectedIndex => {
    let distance = (selectedIndex - index + slides.length) % slides.length;
    if (distance > slides.length / 2) distance -= slides.length;
    setActiveIndex(previous => previous + distance);
  };
  // Keep the same keyed panels moving through a fixed center slot. The extra
  // panel on each edge enters outside the viewport, making wraparound seamless.
  const offsets = slides.length === 1 ? [0] : [-3, -2, -1, 0, 1, 2, 3];

  return (
    <section className="collection-gallery" aria-roledescription="carousel" aria-label={title}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
      <div className={`collection-gallery-panels ${slides.length === 1 ? 'single-slide' : ''}`}>
        {offsets.map(offset => {
          const position = activeIndex + offset;
          const slideIndex = indexFor(position);
          const slide = slides[slideIndex];
          const active = offset === 0;
          const distance = Math.abs(offset);
          const panelPosition = active ? 'is-center' : distance === 1 ? 'is-near' : 'is-far';
          const accessible = compact ? active : Math.abs(offset) <= 2 && !offsets.some(other =>
            Math.abs(other) <= 2 && indexFor(activeIndex + other) === slideIndex &&
            (Math.abs(other) < Math.abs(offset) || (Math.abs(other) === Math.abs(offset) && other > offset)));
          return (
            <article key={position} className={`collection-gallery-panel ${panelPosition} ${offset < 0 ? 'is-left' : offset > 0 ? 'is-right' : ''} ${active ? 'active' : ''} ${slide.product ? 'is-product' : ''}`}
              style={{ '--offset': offset, '--side': Math.sign(offset) }} data-text-position={slide.position || 'bottom'}
              aria-hidden={!accessible} aria-roledescription="slide" aria-label={slide.title}>
              {slide.video
                ? <GalleryVideo src={slide.image} playing={active && !hidden && !reducedMotion} />
                : <img src={slide.image} alt="" loading={active ? 'eager' : 'lazy'} decoding="async" fetchPriority={active ? 'high' : 'auto'} />}
              <button type="button" className="collection-gallery-select" onClick={() => setActiveIndex(position)} aria-label={`Show ${slide.title}`} aria-pressed={active} tabIndex={accessible ? 0 : -1} />
              <div className="collection-gallery-caption" aria-hidden={!active}>
                <span>{slide.eyebrow}</span><h2>{slide.title}</h2>
                {slide.subtitle && <p>{slide.subtitle}</p>}
                <div className="collection-gallery-cta">
                  {slide.price && <strong>{slide.price}</strong>}
                  {!slide.hideCta && (slide.onExplore
                    ? <button type="button" onClick={slide.onExplore} tabIndex={active ? 0 : -1}>{slide.buttonText || 'Explore product'}<ArrowUpRight size={17} /></button>
                    : <TransitionLink to={slide.href || '/shop'} tabIndex={active ? 0 : -1}>{slide.buttonText || 'Explore collection'}<ArrowUpRight size={17} /></TransitionLink>)}
                </div>
              </div>
              {active && slide.extraContent}
            </article>
          );
        })}
      </div>
      {slides.length > 1 && <div className="collection-gallery-controls">
        <div className="collection-gallery-dots">{slides.map((slide, slideIndex) => <button type="button" key={slide.id} className={index === slideIndex ? 'active' : ''} aria-label={`Go to ${slide.title}`} aria-pressed={index === slideIndex} onClick={() => selectSlide(slideIndex)} />)}</div>
      </div>}
    </section>
  );
}
