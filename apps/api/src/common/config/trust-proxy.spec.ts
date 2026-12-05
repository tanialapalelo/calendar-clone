import { trustProxyHops } from './urls';

describe('trustProxyHops', () => {
  const original = process.env.TRUST_PROXY_HOPS;
  afterEach(() => {
    if (original === undefined) delete process.env.TRUST_PROXY_HOPS;
    else process.env.TRUST_PROXY_HOPS = original;
  });

  it('defaults to one proxy (nginx in production)', () => {
    delete process.env.TRUST_PROXY_HOPS;
    expect(trustProxyHops()).toBe(1);
  });

  it('lets 0 mean "no proxy", so a forged X-Forwarded-For is not believed', () => {
    process.env.TRUST_PROXY_HOPS = '0';
    expect(trustProxyHops()).toBe(0);
  });

  it('accepts a larger number of proxies', () => {
    process.env.TRUST_PROXY_HOPS = '2';
    expect(trustProxyHops()).toBe(2);
  });

  it.each(['', 'abc', '-1', '1.5'])('falls back to 1 for %p', (value) => {
    process.env.TRUST_PROXY_HOPS = value;
    expect(trustProxyHops()).toBe(1);
  });
});
