import { dnsTargetView, entrypointFetchError } from './domain-entrypoint';
import type { DomainEntrypoint } from '@/types';

const WAITING = 'Waiting for the load balancer address';
const CLUSTER_ERROR = "Couldn't read the load balancer address from the cluster. Try again later.";
const LOAD_ERROR = "Couldn't load the load balancer address.";

function makeEntrypoint(overrides: Partial<DomainEntrypoint> = {}): DomainEntrypoint {
  return {
    hostname: 'api.example.com',
    ready: true,
    addresses: [{ value: '203.0.113.10', type: 'ip', recordType: 'A' }],
    mode: 'dedicated',
    status: 'active',
    statusMessage: '',
    ...overrides,
  };
}

function viewOf(overrides: Partial<DomainEntrypoint> = {}) {
  return dnsTargetView(false, { state: 'loaded', data: makeEntrypoint(overrides) });
}

describe('dnsTargetView', () => {
  test('is hidden when DNS is managed', () => {
    expect(dnsTargetView(true, { state: 'loaded', data: makeEntrypoint() })).toEqual({ kind: 'hidden' });
  });

  test('is loading while the fetch is in flight', () => {
    expect(dnsTargetView(false, { state: 'loading' })).toEqual({ kind: 'loading' });
  });

  test('shows an IPv4 address as an A record', () => {
    expect(viewOf()).toEqual({
      kind: 'ready',
      hostname: 'api.example.com',
      rows: [{ value: '203.0.113.10', label: '203.0.113.10 (A)' }],
      shared: false,
    });
  });

  test('keeps the order the API returned for IPv6 and IPv4', () => {
    const view = viewOf({
      addresses: [
        { value: '2001:db8::5', type: 'ip', recordType: 'AAAA' },
        { value: '203.0.113.10', type: 'ip', recordType: 'A' },
      ],
    });
    expect(view).toMatchObject({
      rows: [
        { value: '2001:db8::5', label: '2001:db8::5 (AAAA)' },
        { value: '203.0.113.10', label: '203.0.113.10 (A)' },
      ],
    });
  });

  test('shows a load balancer hostname as a CNAME record', () => {
    const view = viewOf({
      addresses: [{ value: 'lb.example.net', type: 'hostname', recordType: 'CNAME' }],
    });
    expect(view).toMatchObject({ rows: [{ value: 'lb.example.net', label: 'lb.example.net (CNAME)' }] });
  });

  test('marks a shared entry point', () => {
    expect(viewOf({ mode: 'shared' })).toMatchObject({ kind: 'ready', shared: true });
  });

  test('is waiting while the address is pending', () => {
    expect(viewOf({ ready: false, addresses: [], status: 'pending', statusMessage: 'provisioning' })).toEqual({
      kind: 'waiting',
      message: WAITING,
    });
  });

  test('includes the domain error in the waiting message', () => {
    expect(viewOf({ ready: false, addresses: [], status: 'error', statusMessage: 'boom' })).toEqual({
      kind: 'waiting',
      message: `${WAITING}. The domain reports an error: boom`,
    });
  });

  test('uses the plain waiting message when the domain error has no text', () => {
    expect(viewOf({ ready: false, addresses: [], status: 'error', statusMessage: '' })).toEqual({
      kind: 'waiting',
      message: WAITING,
    });
  });

  test('explains a 502 as a cluster read failure', () => {
    expect(dnsTargetView(false, { state: 'failed', httpStatus: 502 })).toEqual({
      kind: 'error',
      message: CLUSTER_ERROR,
    });
  });

  test('uses the generic message for other failures', () => {
    const generic = { kind: 'error', message: LOAD_ERROR };
    expect(dnsTargetView(false, { state: 'failed', httpStatus: 404 })).toEqual(generic);
    expect(dnsTargetView(false, { state: 'failed' })).toEqual(generic);
  });
});

describe('entrypointFetchError', () => {
  test('keeps the HTTP status of a failed request', () => {
    expect(entrypointFetchError({ response: { status: 502 } })).toEqual({ state: 'failed', httpStatus: 502 });
  });

  test('leaves the status out when there was no response', () => {
    expect(entrypointFetchError(new Error('x'))).toStrictEqual({ state: 'failed' });
  });
});
