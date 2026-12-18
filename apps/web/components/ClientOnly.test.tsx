import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ClientOnly } from './ClientOnly';

const Today = () => <p>{new Date().toISOString()}</p>;

describe('ClientOnly', () => {
  it('renders nothing on the server, so nothing there can disagree with the browser', () => {
    const html = renderToString(
      <ClientOnly fallback={<span>loading</span>}>
        <Today />
      </ClientOnly>,
    );
    expect(html).toContain('loading');
    expect(html).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('renders its children in the browser', () => {
    render(
      <ClientOnly>
        <p>calendar</p>
      </ClientOnly>,
    );
    expect(screen.getByText('calendar')).toBeTruthy();
  });
});
