function loadFlag() {
  let mod!: typeof import('./signed-out-flag');
  jest.isolateModules(() => {
    mod = require('./signed-out-flag');
  });
  return mod;
}

describe('signed-out flag', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    window.localStorage.clear();
  });

  it('is off until marked, and off again once cleared', () => {
    const flag = loadFlag();
    expect(flag.isSignedOut()).toBe(false);

    flag.markSignedOut();
    expect(flag.isSignedOut()).toBe(true);
    expect({ ...window.localStorage }).toEqual({ fg_signed_out: '1' });

    flag.clearSignedOut();
    expect(flag.isSignedOut()).toBe(false);
    expect(window.localStorage.length).toBe(0);
  });

  it('survives a module reload', () => {
    loadFlag().markSignedOut();

    expect(loadFlag().isSignedOut()).toBe(true);
  });

  it('does nothing when localStorage throws', () => {
    jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const flag = loadFlag();

    expect(() => flag.markSignedOut()).not.toThrow();
    expect(() => flag.clearSignedOut()).not.toThrow();
    expect(flag.isSignedOut()).toBe(false);
  });

  it('does nothing when a localStorage call throws', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      jest.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
    }
    const flag = loadFlag();

    expect(() => flag.markSignedOut()).not.toThrow();
    expect(() => flag.clearSignedOut()).not.toThrow();
    expect(flag.isSignedOut()).toBe(false);
  });

  it('does nothing during server rendering', () => {
    const windowSpy = jest.spyOn(globalThis, 'window', 'get').mockReturnValue(undefined as never);
    const flag = loadFlag();

    expect(() => flag.markSignedOut()).not.toThrow();
    expect(() => flag.clearSignedOut()).not.toThrow();
    expect(flag.isSignedOut()).toBe(false);
    windowSpy.mockRestore();
  });
});
