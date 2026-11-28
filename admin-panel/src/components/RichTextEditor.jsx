import React, { useMemo } from 'react';
import ReactQuill from 'react-quill-new';
import { sanitizeEditorHtml } from '../utils/sanitizeEditorHtml';
import 'react-quill-new/dist/quill.snow.css';

/** Sanitize both stored content and every HTML export from the editor. */
export default function RichTextEditor({ value, onChange, ...props }) {
  const safeValue = useMemo(() => sanitizeEditorHtml(value), [value]);
  return <ReactQuill {...props} value={safeValue} onChange={html => onChange(sanitizeEditorHtml(html))} />;
}
