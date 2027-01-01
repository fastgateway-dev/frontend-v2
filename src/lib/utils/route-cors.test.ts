import { buildCORS, parseLines, validateOriginRegexes, type CORSFormState } from './route-cors';

const form = (over: Partial<CORSFormState> = {}): CORSFormState => ({
  enabled: true,
  allowOrigins: [],
  allowOriginRegexes: [],
  allowMethods: [],
  allowHeaders: [],
  exposeHeaders: [],
  maxAge: '',
  allowCredentials: false,
  ...over,
});

describe('buildCORS', () => {
  it('is undefined when disabled', () => {
    expect(buildCORS(form({ enabled: false, allowOrigins: ['https://a.com'] }))).toBeUndefined();
  });

  it('is undefined when enabled with nothing set', () => {
    expect(buildCORS(form())).toBeUndefined();
  });

  it("matches today's output", () => {
    const cors = buildCORS(
      form({
        allowOrigins: ['https://a.com'],
        allowMethods: ['GET'],
        maxAge: '600',
        allowCredentials: true,
      })
    );
    expect(cors).toStrictEqual({
      allowOrigins: ['https://a.com'],
      allowMethods: ['GET'],
      maxAge: 600,
      allowCredentials: true,
    });
  });

  // The edit page's JSON.stringify change check depends on matching the API's key order.
  it("emits keys in the API's order", () => {
    const cors = buildCORS(
      form({
        allowOrigins: ['https://a.com'],
        allowOriginRegexes: ['^https://x$'],
        allowMethods: ['GET'],
        allowHeaders: ['X-A'],
        exposeHeaders: ['X-B'],
        maxAge: '600',
        allowCredentials: true,
      })
    );
    expect(Object.keys(cors!)).toEqual([
      'allowOrigins',
      'allowMethods',
      'allowHeaders',
      'exposeHeaders',
      'maxAge',
      'allowCredentials',
      'allowOriginRegexes',
    ]);
  });

  it('carries headers through', () => {
    expect(buildCORS(form({ allowHeaders: ['X-A'], exposeHeaders: ['X-B'] }))).toStrictEqual({
      allowHeaders: ['X-A'],
      exposeHeaders: ['X-B'],
    });
  });

  it('carries regexes through', () => {
    const allowOriginRegexes = ['^https://.*\\.example\\.com$'];
    expect(buildCORS(form({ allowOriginRegexes }))).toStrictEqual({ allowOriginRegexes });
  });

  it('leaves out the regex key when the list is empty', () => {
    expect(buildCORS(form({ allowOrigins: ['*'] }))).not.toHaveProperty('allowOriginRegexes');
  });
});

describe('parseLines', () => {
  it('takes one entry per line and keeps commas', () => {
    expect(parseLines('a{1,3}\\.example\\.com\n\n  ^https://x$  \n')).toEqual([
      'a{1,3}\\.example\\.com',
      '^https://x$',
    ]);
  });

  it('is empty for empty text', () => {
    expect(parseLines('')).toEqual([]);
  });
});

describe('validateOriginRegexes', () => {
  it('accepts an empty list', () => {
    expect(validateOriginRegexes([])).toBeNull();
  });

  it('rejects an entry over 1024 characters', () => {
    expect(validateOriginRegexes(['x'.repeat(1025)])).toContain('1024');
    expect(validateOriginRegexes(['x'.repeat(1024)])).toBeNull();
  });

  it('rejects \\C', () => {
    expect(validateOriginRegexes(['^a\\Cb$'])).toContain('\\C');
  });

  it('accepts an escaped backslash followed by C', () => {
    expect(validateOriginRegexes(['^a\\\\Cb$'])).toBeNull();
  });

  it('rejects a bare *', () => {
    expect(validateOriginRegexes(['*'])).not.toBeNull();
  });

  it('accepts RE2 syntax', () => {
    expect(validateOriginRegexes(['^https://.*\\.example\\.com$', '(?i)^https://x$'])).toBeNull();
  });
});
