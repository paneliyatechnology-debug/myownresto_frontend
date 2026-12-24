import { describe, expect, it } from 'vitest';
import { isLoopbackOrigin, publicUrl, resolvePublicOrigin } from './publicUrl';

describe('customer-facing QR URLs', () => {
  it('uses the configured origin or current site when unset', () => {
    expect(publicUrl(resolvePublicOrigin('https://orders.example.com/', 'http://localhost:5175'), '/qr/test')).toBe('https://orders.example.com/qr/test');
    expect(resolvePublicOrigin('', 'http://localhost:5175')).toBe('http://localhost:5175');
  });
  it('detects loopback and rejects invalid origins and unsafe paths', () => {
    expect(isLoopbackOrigin('http://localhost:5175')).toBe(true);
    expect(isLoopbackOrigin('https://orders.example.com')).toBe(false);
    expect(() => resolvePublicOrigin('https://orders.example.com/path', '')).toThrow();
    expect(() => publicUrl('https://orders.example.com', '//another.example')).toThrow();
  });
});
