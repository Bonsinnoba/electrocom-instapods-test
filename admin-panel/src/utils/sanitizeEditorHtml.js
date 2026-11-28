import DOMPurify from 'dompurify';

const VIDEO_HOSTS = new Set(['www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com']);

export function sanitizeEditorHtml(html) {
  const clean = DOMPurify.sanitize(String(html || ''), { ADD_TAGS: ['iframe'], ADD_ATTR: ['allowfullscreen', 'frameborder'] });
  const content = document.createElement('template');
  content.innerHTML = clean;
  for (const frame of content.content.querySelectorAll('iframe')) {
    try {
      const url = new URL(frame.getAttribute('src'));
      if (url.protocol !== 'https:' || !VIDEO_HOSTS.has(url.hostname)) throw new Error('Untrusted video');
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
      frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    } catch {
      frame.remove();
    }
  }
  return content.innerHTML;
}
