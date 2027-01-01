import { fieldProblem, saveRefusal, serverError } from './settings-error';

test('serverError gives only a text that the server wrote', () => {
  expect(serverError({ response: { data: { error: 'no' } } })).toBe('no');
  expect(serverError({ response: { data: '<html>error</html>' } })).toBeUndefined();
  expect(serverError({ response: { data: { error: ' ' } } })).toBeUndefined();
  expect(serverError(new Error('Network Error'))).toBeUndefined();
});

test('saveRefusal leaves out what does not say whether the save was done', () => {
  const answer = (status: number) => ({ response: { status, data: { error: 'no' } } });
  expect([400, 403, 500].map((status) => saveRefusal(answer(status)))).toEqual(['no', 'no', 'no']);
  expect([502, 503, 504].map((status) => saveRefusal(answer(status)))).toEqual([undefined, undefined, undefined]);
  expect(saveRefusal(new Error('Network Error'))).toBeUndefined();
});

describe('fieldProblem', () => {
  const fields = { allowedDomains: ['example.com', '@example.com'], clientId: null };

  test('names an entry by its number, counted from 1, and its value', () => {
    expect(fieldProblem('allowedDomains[1] must be a domain such as example.com', fields)).toEqual({
      field: 'allowedDomains',
      text: 'Entry 2, "@example.com", must be a domain such as example.com.',
    });
  });

  test('a problem of the whole field', () => {
    expect(fieldProblem('clientId can have at most 255 characters', fields)).toEqual({
      field: 'clientId',
      text: 'Can have at most 255 characters.',
    });
  });

  test('is null for a text about no known field', () => {
    expect(fieldProblem('SSO requires a base URL', fields)).toBeNull();
    expect(fieldProblem("can't save the settings", fields)).toBeNull();
    expect(fieldProblem('toString is odd', fields)).toBeNull();
  });
});
