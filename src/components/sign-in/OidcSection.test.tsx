import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { signInApi, ssoApi } from '@/lib/api';
import type { SSOConfig } from '@/types';
import { OidcSection } from './OidcSection';

jest.mock('@/lib/api', () => ({
  ssoApi: { getConfig: jest.fn(), updateConfig: jest.fn() },
  signInApi: { getPolicy: jest.fn(), getJwt: jest.fn() },
}));

const updateConfig = ssoApi.updateConfig as jest.Mock;
const getPolicy = signInApi.getPolicy as jest.Mock;

const saved: SSOConfig = {
  id: '1',
  enabled: true,
  providerName: 'Example ID',
  issuerUrl: 'https://id.example.com',
  clientId: 'fastgateway',
  scopes: ['openid', 'email'],
  createdAt: '',
  updatedAt: '',
};
const nothing: SSOConfig = { ...saved, enabled: false, providerName: '', issuerUrl: '', clientId: '' };

const setup = (over: Partial<SSOConfig> = {}) => {
  const config = { ...saved, ...over };
  (ssoApi.getConfig as jest.Mock).mockResolvedValue(config);
  const onSaved = jest.fn();
  function Page() {
    const [current, setCurrent] = useState(config);
    onSaved.mockImplementation(setCurrent);
    return <OidcSection saved={current} onSaved={onSaved} />;
  }
  render(<Page />);
  return { onSaved, user: userEvent.setup() };
};
const save = () => screen.getByRole('button', { name: 'Save' });
const secret = () => screen.getByLabelText('Client secret') as HTMLInputElement;
const issuer = () => screen.getByLabelText('Issuer URL');
const retype = async (user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) => {
  await user.clear(field);
  await user.type(field, text);
};

let confirm: jest.SpyInstance;
beforeEach(() => {
  jest.resetAllMocks();
  updateConfig.mockImplementation(async ({ clientSecret: _, ...input }) => ({ ...saved, ...input }));
  getPolicy.mockResolvedValue({ allowedDomains: [], allowedEmails: [], autoRegister: true, forceSSO: false });
  (signInApi.getJwt as jest.Mock).mockResolvedValue({ enabled: false, providers: [] });
  confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
});

test('sends only OIDC fields, without a blank secret', async () => {
  const { user, onSaved } = setup();
  await retype(user, screen.getByLabelText('Provider name'), ' Example ');
  await user.click(save());
  await screen.findByText('Saved.');
  expect(updateConfig.mock.calls).toEqual([
    [
      {
        enabled: true,
        providerName: 'Example',
        issuerUrl: 'https://id.example.com',
        clientId: 'fastgateway',
        scopes: ['openid', 'email'],
      },
    ],
  ]);
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ providerName: 'Example' }));
});

test('sends enabled as ticked', async () => {
  const { user } = setup({ enabled: false });
  await user.click(save());
  await waitFor(() => expect(updateConfig).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false })));
  await screen.findByText('Saved.');
  await user.click(screen.getByLabelText('Turn on OIDC sign-in'));
  await user.click(save());
  await waitFor(() => expect(updateConfig).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: true })));
});

test('sends a new secret once, and forgets it after the save', async () => {
  const { user } = setup();
  await user.type(secret(), 'new-secret');
  await user.click(save());
  await screen.findByText('Saved.');
  expect(updateConfig).toHaveBeenLastCalledWith(expect.objectContaining({ clientSecret: 'new-secret' }));
  expect(secret()).toHaveValue('');
  await user.click(save());
  await waitFor(() => expect(updateConfig).toHaveBeenCalledTimes(2));
  expect(updateConfig.mock.calls[1][0]).not.toHaveProperty('clientSecret');
});

test('the browser is not invited to fill in a saved password', () => {
  setup();
  expect(secret()).toHaveAttribute('type', 'password');
  expect(secret()).toHaveAttribute('autocomplete', 'new-password');
});

describe('another issuer URL', () => {
  test('needs the secret again, says why, and sends nothing without it', async () => {
    const { user } = setup();
    expect(secret()).toHaveAccessibleDescription(/blank to keep/i);
    await retype(user, issuer(), 'https://other.example.com');
    expect(secret()).toHaveAccessibleDescription(/issuer URL changed.*secret/i);
    await user.click(save());
    await waitFor(() => expect(secret()).toHaveFocus());
    expect(secret()).toBeInvalid();
    expect(updateConfig).not.toHaveBeenCalled();

    await user.type(secret(), 'other-secret');
    await user.click(save());
    await waitFor(() => expect(updateConfig).toHaveBeenCalledTimes(1));
  });

  // Older releases stored the space.
  test.each(['https://id.example.com', ' https://id.example.com '])('space around %p is no change', async (issuerUrl) => {
    const { user } = setup({ issuerUrl });
    await user.type(issuer(), ' ');
    await user.click(save());
    await waitFor(() => expect(updateConfig).toHaveBeenCalled());
  });

  test('explains the refusal when another owner changed the stored issuer', async () => {
    const { user } = setup();
    updateConfig.mockRejectedValue({
      response: { status: 400, data: { error: 'clientSecret is required when issuerUrl changes' } },
    });
    await user.click(save());
    await waitFor(() => expect(secret()).toHaveFocus());
    expect(secret()).toHaveAccessibleDescription(/stored issuer URL is different/);
    expect(secret()).not.toHaveAccessibleDescription(/blank/);
  });
});

test('first set-up needs every field', async () => {
  const { user } = setup(nothing);
  await user.click(save());
  await waitFor(() => expect(screen.getByLabelText('Provider name')).toHaveFocus());
  for (const name of ['Provider name', 'Issuer URL', 'Client ID', 'Client secret']) {
    expect(screen.getByLabelText(name)).toBeInvalid();
  }
  expect(updateConfig).not.toHaveBeenCalled();
});

test('a server error about a field is shown in that field', async () => {
  const { user } = setup();
  updateConfig.mockRejectedValue({
    response: { status: 400, data: { error: 'scopes[1] must not have control or invisible characters' } },
  });
  await user.click(save());
  await waitFor(() => expect(screen.getByLabelText('Scopes')).toHaveAccessibleDescription(/Entry 2, "email", must not/));
});

test('any other server error is shown in the section; the secret stays for another try', async () => {
  const { user } = setup();
  updateConfig.mockRejectedValue({
    response: { status: 400, data: { error: 'SSO requires a base URL to be configured in System Settings' } },
  });
  await user.type(secret(), 's');
  await user.click(save());
  expect(await screen.findByRole('alert')).toHaveTextContent('SSO requires a base URL');
  expect(secret()).toHaveValue('s');
});

test('asks before turning it on signs people out through Force SSO', async () => {
  const { user } = setup({ enabled: false });
  getPolicy.mockResolvedValue({ allowedDomains: ['example.com'], allowedEmails: [], autoRegister: true, forceSSO: true });
  confirm.mockReturnValue(false);
  await user.click(screen.getByLabelText('Turn on OIDC sign-in'));
  await user.click(save());
  await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/at example\.com will be signed out/)));
  expect(updateConfig).not.toHaveBeenCalled();
});

test('asks before turning it off', async () => {
  const { user } = setup();
  confirm.mockReturnValue(false);
  await user.click(screen.getByLabelText('Turn on OIDC sign-in'));
  await user.click(save());
  await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/can't sign in with OIDC/)));
  expect(updateConfig).not.toHaveBeenCalled();
});
