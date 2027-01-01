import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { signInApi, ssoApi } from '@/lib/api';
import type { SignInPolicyView } from '@/types';
import { PolicySection } from './PolicySection';

jest.mock('@/lib/api', () => ({
  ssoApi: { getConfig: jest.fn() },
  signInApi: { getPolicy: jest.fn(), getJwt: jest.fn(), updatePolicy: jest.fn() },
}));

const getPolicy = signInApi.getPolicy as jest.Mock;
const updatePolicy = signInApi.updatePolicy as jest.Mock;

const saved: SignInPolicyView = {
  allowedDomains: ['example.com'],
  allowedEmails: [],
  autoRegister: true,
  forceSSO: false,
  hasPasswordOwner: true,
};

const setup = (over: Partial<SignInPolicyView> = {}, stored: { oidc?: boolean; jwt?: boolean } = {}) => {
  const policy = { ...saved, ...over };
  getPolicy.mockResolvedValue(policy);
  (ssoApi.getConfig as jest.Mock).mockResolvedValue({ enabled: stored.oidc ?? false });
  (signInApi.getJwt as jest.Mock).mockResolvedValue({ enabled: stored.jwt ?? false, providers: [] });
  const onSaved = jest.fn();
  function Page() {
    const [current, setCurrent] = useState(policy);
    onSaved.mockImplementation(setCurrent);
    return <PolicySection saved={current} onSaved={onSaved} />;
  }
  render(<Page />);
  return { onSaved, user: userEvent.setup() };
};
const save = () => screen.getByRole('button', { name: 'Save' });
const refuse = (error: string) => updatePolicy.mockRejectedValue({ response: { status: 400, data: { error } } });

let confirm: jest.SpyInstance;
beforeEach(() => {
  jest.resetAllMocks();
  updatePolicy.mockImplementation(async (policy) => ({ ...policy, hasPasswordOwner: true }));
  confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
});

test('saves all four fields and shows what the server returned', async () => {
  const { user, onSaved } = setup();
  const returned = { ...saved, allowedDomains: ['from-the-server.example.com'], hasPasswordOwner: false };
  updatePolicy.mockResolvedValue(returned);

  await user.type(screen.getByLabelText('Allowed emails'), 'ana@example.com{Enter}');
  await user.click(screen.getByLabelText('Auto-register'));
  await user.click(save());

  expect(updatePolicy).toHaveBeenCalledWith({
    allowedDomains: ['example.com'],
    allowedEmails: ['ana@example.com'],
    autoRegister: false,
    forceSSO: false,
  });
  expect(await screen.findByText('Saved.')).toBeInTheDocument();
  expect(screen.getByText('from-the-server.example.com')).toBeInTheDocument();
  expect(screen.queryByText('ana@example.com')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Auto-register')).toBeChecked();
  expect(onSaved).toHaveBeenCalledWith(returned);
});

test('a domain that was typed but not entered is saved too', async () => {
  const { user } = setup({ allowedDomains: [] });
  await user.type(screen.getByLabelText('Allowed domains'), 'example.org');
  await user.click(save());
  expect(updatePolicy).toHaveBeenCalledWith(expect.objectContaining({ allowedDomains: ['example.org'] }));
});

test('says what an empty list means, and that both lists must match', () => {
  setup();
  expect(screen.getByLabelText('Allowed domains')).toHaveAccessibleDescription(/empty.*every domain/i);
  expect(screen.getByLabelText('Allowed emails')).toHaveAccessibleDescription(/empty.*every email.*must match both/i);
});

test('warns about emails outside the allowed domains', async () => {
  const { user } = setup();
  await user.type(screen.getByLabelText('Allowed emails'), 'ana@Example.com{Enter}bo@example.org{Enter}');
  const warning = screen.getByText(/always be refused/);
  expect(warning).toHaveTextContent('bo@example.org');
  expect(warning).not.toHaveTextContent('ana@');
});

test('warns when no owner can use a password', () => {
  setup({ hasPasswordOwner: false });
  expect(screen.getByText(/No active owner can sign in with a password/)).toBeInTheDocument();
});

describe('a refused entry', () => {
  test('is named in its field, which gets the focus; the edits stay', async () => {
    const { user } = setup();
    refuse('allowedDomains[1] must be a domain such as example.com');
    const domains = screen.getByLabelText('Allowed domains');
    await user.type(domains, '@example.org{Enter}');
    await user.click(save());

    await waitFor(() => expect(domains).toHaveFocus());
    expect(domains).toBeInvalid();
    expect(domains).toHaveAccessibleDescription(/Entry 2, "@example\.org", must be a domain such as example\.com/);
    expect(screen.getByText('@example.org')).toBeInTheDocument();
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();
  });

  test('goes away with the next save that works', async () => {
    const { user } = setup();
    refuse('allowedEmails must not contain only blank entries');
    await user.click(save());
    await waitFor(() => expect(screen.getByLabelText('Allowed emails')).toBeInvalid());
    updatePolicy.mockResolvedValue(saved);
    await user.click(save());
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(screen.getByLabelText('Allowed emails')).toBeValid();
  });
});

test('shows any other error in the section', async () => {
  const { user } = setup();
  refuse("can't save the sign-in settings right now, try again");
  await user.click(save());
  expect(await screen.findByRole('alert')).toHaveTextContent("can't save the sign-in settings right now");
});

test('without an answer, says that the save is not certain', async () => {
  const { user } = setup();
  updatePolicy.mockRejectedValue(new Error('Network Error'));
  await user.click(save());
  expect(await screen.findByRole('alert')).toHaveTextContent(/may not be saved/);
});

describe('Force SSO', () => {
  test('asks before it signs people out, and sends nothing when the answer is no', async () => {
    const { user } = setup({}, { jwt: true });
    confirm.mockReturnValue(false);
    await user.click(screen.getByLabelText('Force SSO'));
    await user.click(save());
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/at example\.com will be signed out/)));
    expect(updatePolicy).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Force SSO')).toBeChecked();
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();

    confirm.mockReturnValue(true);
    await user.click(save());
    await waitFor(() => expect(updatePolicy).toHaveBeenCalledTimes(1));
  });

  test('asks when the domains change while it is on', async () => {
    const { user } = setup({ forceSSO: true }, { oidc: true });
    await user.click(screen.getByRole('button', { name: 'Remove example.com' }));
    await user.click(save());
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/Everyone except owners/)));
  });

  test('does not ask when nobody is signed out', async () => {
    const { user } = setup({}, {});
    await user.click(screen.getByLabelText('Force SSO'));
    await user.click(save());
    await waitFor(() => expect(updatePolicy).toHaveBeenCalled());
    expect(confirm).not.toHaveBeenCalled();
  });

  test('goes by what is stored now, not by what the page loaded', async () => {
    const { user } = setup({ forceSSO: true }, { oidc: true });
    getPolicy.mockResolvedValue({ ...saved, forceSSO: false }); // another owner turned it off
    await user.click(save());
    await waitFor(() => expect(confirm).toHaveBeenCalled());
  });
});

test('keeps the focus while it saves with the Enter key', async () => {
  let answer: (policy: SignInPolicyView) => void = () => {};
  updatePolicy.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { user } = setup();
  save().focus();
  await user.keyboard('{Enter}');
  await user.keyboard('{Enter}');
  expect(screen.getByLabelText('Force SSO')).toBeDisabled();
  answer(saved);
  await screen.findByText('Saved.');
  expect(updatePolicy).toHaveBeenCalledTimes(1);
  expect(save()).toHaveFocus();
  expect(screen.getByLabelText('Force SSO')).toBeEnabled();
});

test('"Saved." goes away with the next change', async () => {
  const { user } = setup();
  await user.click(save());
  await screen.findByText('Saved.');
  await user.click(screen.getByLabelText('Auto-register'));
  expect(screen.queryByText('Saved.')).not.toBeInTheDocument();
  expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  expect(within(screen.getByRole('status')).queryByText('Unsaved changes')).not.toBeInTheDocument();
});
