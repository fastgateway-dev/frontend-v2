import { buildExtensionPolicy } from './extension-policy';

const dynamicModule = { url: 'https://example.com/m.so', sha256: 'a'.repeat(64) };

test('a dynamic module alone makes a policy', () => {
  expect(buildExtensionPolicy({ dynamicModule })).toEqual({ dynamicModule });
});

test('nothing configured makes no policy', () => {
  expect(buildExtensionPolicy({ lua: undefined, wasm: undefined, extProc: undefined, dynamicModule: undefined })).toBeUndefined();
  expect(buildExtensionPolicy(undefined)).toBeUndefined();
});

test('the order of the fields does not depend on the input', () => {
  const lua = { type: 'Inline' as const, inline: 'x' };
  expect(JSON.stringify(buildExtensionPolicy({ dynamicModule, lua }))).toBe(JSON.stringify(buildExtensionPolicy({ lua, dynamicModule })));
});
