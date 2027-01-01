import { loadPage } from './load-page';

const original = Object.getOwnPropertyDescriptor(window, 'location')!;
const location = { href: '/projects', reload: jest.fn() };

beforeEach(() => {
  location.reload.mockClear();
  Object.defineProperty(window, 'location', { configurable: true, value: location });
});
afterEach(() => Object.defineProperty(window, 'location', original));

const show = (persisted: boolean) =>
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));

it('leaves with a full page load', () => {
  loadPage('/login');

  expect(location.href).toBe('/login');
});

it('loads afresh when the browser brings the left page back from memory', () => {
  loadPage('/login');

  show(false);
  expect(location.reload).not.toHaveBeenCalled();

  show(true);
  expect(location.reload).toHaveBeenCalled();
});
