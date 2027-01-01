import { buildHeadersSettings, effectiveMtlsOptional, mtlsOptionalLocked } from './domain-settings';

describe('buildHeadersSettings', () => {
  it('sends nothing when Retry-After is left on', () => {
    expect(buildHeadersSettings(false)).toBeUndefined();
  });

  it('sends the disable flag', () => {
    expect(buildHeadersSettings(true)).toEqual({ disableRetryAfterHeader: true });
  });
});

describe('mtlsOptionalLocked', () => {
  it('is unlocked without matchers', () => {
    expect(mtlsOptionalLocked([], [])).toBe(false);
  });

  it('is locked by a SAN matcher', () => {
    expect(mtlsOptionalLocked([{ type: 'DNS', value: 'a' }], [])).toBe(true);
  });

  it('is locked by a hash matcher', () => {
    expect(mtlsOptionalLocked([], ['ab'])).toBe(true);
  });
});

describe('effectiveMtlsOptional', () => {
  it('keeps the chosen Optional mode without matchers', () => {
    expect(effectiveMtlsOptional(true, [], [])).toBe(true);
  });

  it('forces Required when a matcher is set', () => {
    expect(effectiveMtlsOptional(true, [], ['ab'])).toBe(false);
  });

  it('keeps the chosen Required mode', () => {
    expect(effectiveMtlsOptional(false, [], [])).toBe(false);
  });
});
