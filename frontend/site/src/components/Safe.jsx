import DOMPurify from 'dompurify';
import { marked } from 'marked';

const clean = (html) => DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'script'], FORBID_ATTR: ['style'] });

export function SafeHtml({ html, className = 'prose' }) {
  return <div className={className} dangerouslySetInnerHTML={{ __html: clean(html || '') }} />;
}
// Raw HTML inside markdown is escaped first, then output is sanitized again.
export function Markdown({ text, className = 'prose' }) {
  const escaped = (text || '').replace(/</g, '&lt;');
  return <div className={className} dangerouslySetInnerHTML={{ __html: clean(marked.parse(escaped)) }} />;
}
