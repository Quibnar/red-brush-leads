import { describe, it, expect } from 'vitest';
import { clientAddress, clientIp } from './util';

describe('clientAddress (review H1: never trust the first X-Forwarded-For entry)', () => {
  it('uses Fastly-Client-IP for the visitor and the last XFF hop as the edge (via Firebase Hosting)', () => {
    const a = clientAddress({ 'x-forwarded-for': '203.0.113.7, 151.101.1.195', 'fastly-client-ip': '203.0.113.7' });
    expect(a).toEqual({ ip: '203.0.113.7', edge: '151.101.1.195' });
  });

  it('ignores a forged first XFF entry', () => {
    const a = clientAddress({ 'x-forwarded-for': '1.2.3.4, 198.51.100.9' });
    expect(a.ip).toBe('198.51.100.9');
    expect(a.edge).toBe('198.51.100.9');
  });

  it('a forged Fastly-Client-IP on a direct hit still leaves the real caller as the edge', () => {
    const a = clientAddress({ 'x-forwarded-for': '9.9.9.9, 198.51.100.9', 'fastly-client-ip': '9.9.9.9' });
    expect(a.ip).toBe('9.9.9.9');
    expect(a.edge).toBe('198.51.100.9');
  });

  it('handles array headers, whitespace and a missing header', () => {
    expect(clientAddress({ 'x-forwarded-for': [' 10.0.0.1 ,  10.0.0.2 '] }).edge).toBe('10.0.0.2');
    expect(clientAddress({}, '127.0.0.1')).toEqual({ ip: '127.0.0.1', edge: '127.0.0.1' });
    expect(clientAddress({})).toEqual({ ip: 'unknown', edge: 'unknown' });
  });

  it('clientIp returns the visitor estimate', () => {
    expect(clientIp({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' })).toBe('5.6.7.8');
  });
});
