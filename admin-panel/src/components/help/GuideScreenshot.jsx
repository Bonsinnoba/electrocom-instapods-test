import React from 'react';
import './GuideScreenshot.css';

export default function GuideScreenshot({ file, caption }) {
  const src = `${import.meta.env.BASE_URL}help/current/${file}.jpg`;
  return <figure className="guide-screenshot">
    <a href={src} target="_blank" rel="noopener noreferrer" aria-label={`Open full-size screenshot: ${caption}`}>
      <img src={src} alt={caption} width="1440" height="1000" loading="lazy" decoding="async" />
    </a>
    <figcaption><strong>{caption}</strong><span>Current interface with sample data. Available actions depend on your role. Select the image to view it full size.</span></figcaption>
  </figure>;
}
