import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { signInApi, ssoApi } from '@/lib/api';
import type { JwtProvider, JwtSettings, SignInPolicy } from '@/types';
import { JwtSection } from './JwtSection';

jest.mock('@/lib/api', () => ({
  ssoApi: { getConfig: jest.fn() },
  signInApi: { getPolicy: jest.fn(), getJwt: jest.fn(), updateJwt: jest.fn(), testJwt: jest.fn() },
}));

const updateJwt = signInApi.updateJwt as jest.Mock;
const testJwt = signInApi.testJwt as jest.Mock;
const getPolicy = signInApi.getPolicy as jest.Mock;

const provider = (n: number): JwtProvider => ({
  label: `Proxy ${n}`,
  header: `X-Jwt-${n}`,
  issuer: `proxy-${n}.example.com`,
  audience: 'http://fastgateway.example.com',
  jwksUrl: `https://proxy-${n}.example.com/jwks.json`,
  emailClaim: 'email',
});
const open: SignInPolicy = { allowedDomains: [], allowedEmails: [], autoRegister: true, forceSSO: false };
const closed: SignInPolicy = { ...open, allowedDomains: ['example.com'] };

const setup = (over: Partial<JwtSettings> = {}, policy: SignInPolicy | 'unknown' = closed) => {
  const saved = { enabled: true, providers: [provider(1), provider(2)], ...over };
  const known = policy === 'unknown' ? undefined : policy;
  getPolicy.mockResolvedValue(known);
  (signInApi.getJwt as jest.Mock).mockResolvedValue(saved);
  const onSaved = jest.fn();
  function Page() {
    const [current, setCurrent] = useState<JwtSettings>(saved);
    onSaved.mockImplementation(setCurrent);
    return <JwtSection saved={current} onSaved={onSaved} policy={known} />;
  }
  render(<Page />);
  return { onSaved, user: userEvent.setup() };
};
const save = () => screen.getByRole('button', { name: 'Save' });
const button = (name: string) => screen.getByRole('button', { name });

let confirm: jest.SpyInstance;
beforeEach(() => {
  jest.resetAllMocks();
  updateJwt.mockImplementation(async (settings) => settings);
  (ssoApi.getConfig as jest.Mock).mockResolvedValue({ enabled: false });
  confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
});

test('add, edit and remove change only the form until Save', async () => {
  const { user, onSaved } = setup();

  await user.click(button('Remove Proxy 1'));
  expect(screen.queryByText('Proxy 1')).not.toBeInTheDocument();

  await user.click(button('Edit Proxy 2'));
  await user.clear(screen.getByLabelText('Label'));
  await user.type(screen.getByLabelText('Label'), 'Renamed');
  await user.click(button('Done'));
  expect(screen.getByText('Renamed')).toBeInTheDocument();

  await user.click(button('Add provider'));
  const dialog = within(screen.getByRole('dialog', { name: 'Add provider' }));
  await user.type(dialog.getByLabelText('Header'), 'X-Jwt-3');
  await user.type(dialog.getByLabelText('Issuer'), ' proxy-3.example.com ');
  await user.type(dialog.getByLabelText('Audience'), 'a');
  await user.type(dialog.getByLabelText('JWKS URL'), 'https://proxy-3.example.com');
  await user.click(dialog.getByRole('button', { name: 'Done' }));
  expect(screen.getByText('JWT 2')).toBeInTheDocument();
  expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  expect(updateJwt).not.toHaveBeenCalled();

  await user.click(save());
  await screen.findByText('Saved.');
  const sent = {
    enabled: true,
    providers: [
      { ...provider(2), label: 'Renamed' },
      {
        label: '',
        header: 'X-Jwt-3',
        issuer: 'proxy-3.example.com',
        audience: 'a',
        jwksUrl: 'https://proxy-3.example.com',
        emailClaim: '',
      },
    ],
  };
  expect(updateJwt).toHaveBeenCalledWith(sent);
  expect(onSaved).toHaveBeenCalledWith(sent);
});

test('shows what the server returned after a save', async () => {
  const { user } = setup();
  updateJwt.mockResolvedValue({ enabled: false, providers: [provider(7)] });
  await user.click(save());
  expect(await screen.findByText('Proxy 7')).toBeInTheDocument();
  expect(screen.queryByText('Proxy 1')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Turn on JWT sign-in')).not.toBeChecked();
});

test('Add provider is off at 10', async () => {
  const { user } = setup({ providers: Array.from({ length: 10 }, (_, i) => provider(i + 1)) });
  expect(button('Add provider')).toBeDisabled();
  await user.click(button('Remove Proxy 10'));
  expect(button('Add provider')).toBeEnabled();
});

test('after the 10th provider, the focus goes to the list, because Add provider is off', async () => {
  const { user } = setup({ providers: Array.from({ length: 9 }, (_, i) => provider(i + 1)) });
  await user.click(button('Add provider'));
  for (const [label, text] of [['Header', 'X'], ['Issuer', 'i'], ['Audience', 'a'], ['JWKS URL', 'https://example.com']]) {
    await user.type(screen.getByLabelText(label), text);
  }
  await user.click(button('Done'));
  expect(button('Add provider')).toBeDisabled();
  expect(screen.getByRole('heading', { name: 'Providers' })).toHaveFocus();
});

test('Done never replaces another provider when the list changed meanwhile', async () => {
  const { user } = setup();
  await user.click(button('Edit Proxy 1'));
  fireEvent.click(button('Remove Proxy 1')); // the page behind is inert, but nothing may depend on that
  await user.type(screen.getByLabelText('Label'), ' edited');
  await user.click(button('Done'));
  await user.click(save());
  await screen.findByText('Saved.');
  expect(updateJwt.mock.calls[0][0].providers).toEqual([provider(2), { ...provider(1), label: 'Proxy 1 edited' }]);
});

test('after a removal, the focus goes to the list', async () => {
  const { user } = setup();
  await user.click(button('Remove Proxy 1'));
  expect(screen.getByRole('heading', { name: 'Providers' })).toHaveFocus();
});

test('a server error shows in the section and keeps the edits', async () => {
  const { user } = setup();
  updateJwt.mockRejectedValue({
    response: { status: 400, data: { error: 'providers[1].issuer is already used by providers[0]' } },
  });
  await user.click(button('Remove Proxy 1'));
  await user.click(button('Add provider'));
  await user.click(button('Cancel'));
  await user.click(save());
  expect(await screen.findByRole('alert')).toHaveTextContent('Issuer is already used by provider 1 (Proxy 2)');
  expect(screen.queryByText('Proxy 1')).not.toBeInTheDocument();
});

describe('Test', () => {
  test('checks the values in the form, unsaved ones too', async () => {
    const { user } = setup();
    testJwt.mockResolvedValue({ keys: 2, check: 'audience', audience: ['https://public.example.com'] });
    await user.click(button('Edit Proxy 1'));
    await user.clear(screen.getByLabelText('Audience'));
    await user.type(screen.getByLabelText('Audience'), 'new');
    await user.click(button('Done'));
    await user.click(button('Test Proxy 1'));

    expect(testJwt).toHaveBeenCalledWith({ ...provider(1), audience: 'new' });
    const result = await screen.findByText(/Expected: new\. Received: https:\/\/public\.example\.com/);
    expect(result.closest('li[data-provider]')).toHaveTextContent('Proxy 1');
    expect(updateJwt).not.toHaveBeenCalled();
  });

  test('a result goes away when its provider changes', async () => {
    const { user } = setup();
    testJwt.mockResolvedValue({ keys: 1, check: 'ok' });
    await user.click(button('Test Proxy 2'));
    expect(await screen.findByText(/The token passes/)).toBeInTheDocument();
    await user.click(button('Edit Proxy 2'));
    await user.click(button('Done'));
    expect(screen.queryByText(/The token passes/)).not.toBeInTheDocument();
  });

  test('a late result is not shown for other values', async () => {
    const { user } = setup();
    let answer: (result: unknown) => void = () => {};
    testJwt.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await user.click(button('Test Proxy 1'));
    expect(button('Test Proxy 1')).toHaveTextContent('Testing...');
    await user.click(button('Edit Proxy 1'));
    await user.click(button('Done'));
    answer({ keys: 1, check: 'ok' });
    await waitFor(() => expect(button('Test Proxy 1')).toHaveTextContent('Test'));
    expect(screen.queryByText(/The token passes/)).not.toBeInTheDocument();
  });

  test('a refused request shows the reason at the provider', async () => {
    const { user } = setup();
    testJwt.mockRejectedValue({ response: { status: 400, data: { error: 'jwksUrl must be an https URL with a host' } } });
    await user.click(button('Test Proxy 1'));
    expect(await screen.findByText('JWKS URL must be an https URL with a host')).toBeInTheDocument();
  });

  test('without an answer, says so', async () => {
    const { user } = setup();
    testJwt.mockRejectedValue(new Error('Network Error'));
    await user.click(button('Test Proxy 1'));
    expect(await screen.findByText(/did not answer as expected/)).toBeInTheDocument();
  });
});

describe('warnings', () => {
  const everyone = /everyone the proxy lets through/;

  test('JWT on with both lists empty', async () => {
    const { user } = setup({}, open);
    expect(screen.getByText(everyone)).toBeInTheDocument();
    await user.click(screen.getByLabelText('Turn on JWT sign-in'));
    expect(screen.queryByText(everyone)).not.toBeInTheDocument();
  });

  test.each<[string, SignInPolicy | 'unknown']>([
    ['with an allowlist', { ...open, allowedEmails: ['ana@example.com'] }],
    ['when the policy is unknown', 'unknown'],
  ])('not %s', (_, policy) => {
    setup({}, policy);
    expect(screen.queryByText(everyone)).not.toBeInTheDocument();
  });

  test('turning it off signs people out at their next refresh', async () => {
    const { user } = setup();
    expect(screen.queryByText(/next refresh/)).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Turn on JWT sign-in'));
    expect(screen.getByText(/came in through the proxy.*next refresh.*15 minutes/)).toBeInTheDocument();
  });

  test('so does removing a provider, or giving it another issuer', async () => {
    const { user } = setup();
    await user.click(button('Remove Proxy 1'));
    expect(screen.getByText(/came in through Proxy 1.*next refresh.*15 minutes/)).toBeInTheDocument();
    await user.click(button('Edit Proxy 2'));
    await user.type(screen.getByLabelText('Issuer'), '.au');
    await user.click(button('Done'));
    expect(screen.getByText(/came in through Proxy 1 or Proxy 2/)).toBeInTheDocument();
  });

  describe('other values for a provider that stays', () => {
    const change = async (user: ReturnType<typeof setup>['user'], label: string, value: string) => {
      await user.click(button('Edit Proxy 2'));
      await user.clear(screen.getByLabelText(label));
      if (value) await user.type(screen.getByLabelText(label), value);
      await user.click(button('Done'));
    };
    const note = () => screen.queryByText(/if the new values don't match their token/);

    test.each([
      ['Header', 'X-Other'],
      ['Audience', 'http://other.example.com'],
      ['JWKS URL', 'https://other.example.com/jwks.json'],
      ['Email claim', 'username'],
    ])('%s: may sign people out, so test first', async (label, value) => {
      const { user } = setup();
      await change(user, label, value);
      expect(note()).toHaveTextContent(/came in through Proxy 2 are signed out at their next refresh.*15 minutes.*Run Test/);
      expect(note()).not.toHaveTextContent('Proxy 1');
      // Nobody is certain to be signed out.
      expect(screen.getAllByText(/next refresh/)).toHaveLength(1);
    });

    test.each([
      ['another label', 'Label', 'Renamed'],
      ['the same header in another case', 'Header', 'x-jwt-2'],
      ['the default email claim left empty', 'Email claim', ''],
    ])('not for %s', async (_, label, value) => {
      const { user } = setup();
      await change(user, label, value);
      expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
      expect(screen.queryByText(/next refresh/)).not.toBeInTheDocument();
    });

    test('not when JWT sign-in was off, or is turned off now', async () => {
      const { user } = setup({ enabled: false });
      await change(user, 'Audience', 'other');
      await user.click(screen.getByLabelText('Turn on JWT sign-in'));
      expect(note()).not.toBeInTheDocument();
      cleanup();

      setup();
      await change(user, 'Audience', 'other');
      await user.click(screen.getByLabelText('Turn on JWT sign-in'));
      expect(note()).not.toBeInTheDocument();
      expect(screen.getByText(/came in through the proxy/)).toBeInTheDocument();
    });

    test('stands beside the note on a removed provider', async () => {
      const { user } = setup();
      await user.click(button('Remove Proxy 1'));
      await change(user, 'Audience', 'other');
      expect(note()).toHaveTextContent('Proxy 2');
      expect(screen.getByText(/came in through Proxy 1 are signed out/)).toBeInTheDocument();
    });
  });

  test('removing a provider while JWT is off signs nobody out', async () => {
    const { user } = setup({ enabled: false });
    await user.click(button('Remove Proxy 1'));
    expect(screen.queryByText(/next refresh/)).not.toBeInTheDocument();
  });
});

describe('when the stored settings are not what the page shows', () => {
  const getJwt = signInApi.getJwt as jest.Mock;

  test.each<[string, JwtSettings]>([
    ['JWT was turned off', { enabled: false, providers: [provider(1), provider(2)] }],
    ['a provider was added', { enabled: true, providers: [provider(1), provider(2), provider(3)] }],
    ['a provider was removed', { enabled: true, providers: [provider(1)] }],
    ['a value was changed', { enabled: true, providers: [provider(1), { ...provider(2), audience: 'other' }] }],
    ['the order was changed', { enabled: true, providers: [provider(2), provider(1)] }],
  ])('saves nothing, says so and keeps the edits: %s', async (_, stored) => {
    const { user, onSaved } = setup({}, { ...closed, forceSSO: true });
    getJwt.mockResolvedValue(stored);
    await user.click(button('Remove Proxy 1'));
    await user.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing was saved.*changed since you opened this page.*Reload/);
    expect(updateJwt).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.queryByText('Proxy 1')).not.toBeInTheDocument();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  // The question can stay open for minutes.
  test('does not overwrite a change made while the Force SSO question is open', async () => {
    const { user } = setup({ enabled: false }, { ...closed, forceSSO: true });
    confirm.mockImplementation(() => {
      getJwt.mockResolvedValue({ enabled: false, providers: [provider(1)] });
      return true;
    });
    await user.click(screen.getByLabelText('Turn on JWT sign-in'));
    await user.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing was saved.*changed since you opened this page.*Reload/);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(updateJwt).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Turn on JWT sign-in')).toBeChecked();
  });

  test('are not read when the answer to the Force SSO question is no', async () => {
    const { user } = setup({ enabled: false }, { ...closed, forceSSO: true });
    let readsBefore = -1;
    confirm.mockImplementation(() => {
      readsBefore = getJwt.mock.calls.length;
      return false;
    });
    await user.click(screen.getByLabelText('Turn on JWT sign-in'));
    await user.click(save());

    await waitFor(() => expect(save()).toHaveTextContent('Save'));
    // Once, to word the question.
    expect(readsBefore).toBe(1);
    expect(getJwt).toHaveBeenCalledTimes(1);
    expect(updateJwt).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('saves when the values are the same', async () => {
    const { user } = setup();
    getJwt.mockResolvedValue({ enabled: true, providers: [{ ...provider(1) }, { ...provider(2) }] });
    await user.click(save());
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
  });

  test('saves nothing when they can not be read, and says so', async () => {
    const { user } = setup();
    getJwt.mockRejectedValue(new Error('Network Error'));
    await user.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing was saved.*could not be read/);
    expect(updateJwt).not.toHaveBeenCalled();
  });
});

test('asks before turning it on signs people out through Force SSO', async () => {
  const { user } = setup({ enabled: false }, { ...open, forceSSO: true });
  confirm.mockReturnValue(false);
  await user.click(screen.getByLabelText('Turn on JWT sign-in'));
  await user.click(save());
  await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/Everyone except owners will be signed out/)));
  expect(updateJwt).not.toHaveBeenCalled();
});

test('never shows a token, even if an answer had one', async () => {
  const { user } = setup();
  testJwt.mockResolvedValue({ keys: 1, check: 'ok', token: 'eyJhbGciOi' });
  await user.click(button('Test Proxy 1'));
  await screen.findByText(/The token passes/);
  expect(document.body).not.toHaveTextContent('eyJhbGciOi');
});
