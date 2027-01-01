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

  it('tells a sign-out that did not finish from one that did', () => {
    const flag = loadFlag();
    expect(flag.signOutState()).toBe('none');

    flag.markSignOutFailed();
    expect({ ...window.localStorage }).toEqual({ fg_signed_out: 'failed' });
    expect(flag.signOutState()).toBe('failed');
    expect(flag.isSignedOut()).toBe(true);

    flag.markSignedOut();
    expect(flag.signOutState()).toBe('done');

    flag.markSignOutFailed();
    flag.clearSignedOut();
    expect(flag.signOutState()).toBe('none');
  });

  it.each([
    ['1', '1'],
    ['failed', 'failed'],
  ])('doubts a sign-out (%s) until told that there is no session after all', (before, after) => {
    const flag = loadFlag();
    window.localStorage.setItem('fg_signed_out', before);

    const restore = flag.doubtSignOut();
    expect(flag.signOutState()).toBe('failed');
    restore();
    expect({ ...window.localStorage }).toEqual({ fg_signed_out: after });
  });

  it('has nothing to doubt without a sign-out, nor to restore after a sign-in', () => {
    const flag = loadFlag();
    flag.doubtSignOut()();
    expect(flag.signOutState()).toBe('none');

    flag.markSignedOut();
    const restore = flag.doubtSignOut();
    flag.clearSignedOut();
    restore();
    expect(flag.signOutState()).toBe('none');
  });

  it.each(['', '0', 'true', 'FAILED'])('reads an unknown value (%j) as signed out', (value) => {
    window.localStorage.setItem('fg_signed_out', value);

    expect(loadFlag().signOutState()).toBe('done');
    expect(loadFlag().isSignedOut()).toBe(true);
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
    expect(() => flag.markSignOutFailed()).not.toThrow();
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
    expect(() => flag.markSignOutFailed()).not.toThrow();
    expect(() => flag.clearSignedOut()).not.toThrow();
    expect(flag.isSignedOut()).toBe(false);
  });

  it('does nothing during server rendering', () => {
    const windowSpy = jest.spyOn(globalThis, 'window', 'get').mockReturnValue(undefined as never);
    const flag = loadFlag();

    expect(() => flag.markSignedOut()).not.toThrow();
    expect(() => flag.markSignOutFailed()).not.toThrow();
    expect(() => flag.clearSignedOut()).not.toThrow();
    expect(flag.isSignedOut()).toBe(false);
    windowSpy.mockRestore();
  });
});
