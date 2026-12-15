import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown, SafeHtml } from '../components/Safe.jsx';
import { EmptyState } from '../components/ui.jsx';

describe('sanitizing', () => {
  it('strips scripts and event handlers from HTML', () => {
    const { container } = render(<SafeHtml html={'<p onclick="x()">a</p><script>alert(1)</script>'} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('[onclick]')).toBeNull();
  });
  it('does not render raw HTML in markdown', () => {
    const { container } = render(<Markdown text={'<img src=x onerror=alert(1)> **ok**'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('strong')).not.toBeNull();
  });
});
describe('EmptyState', () => {
  it('shows its message', () => {
    const { getByRole } = render(<EmptyState title="Henüz yazı yok" />);
    expect(getByRole('status').textContent).toContain('Henüz yazı yok');
  });
});
