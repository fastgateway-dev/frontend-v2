import { useState } from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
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

interface Stored {
  oidc?: boolean;
  jwt?: boolean;
}
const setup = (over: Partial<SignInPolicyView> = {}, stored: Stored = {}) => {
  const policy = { ...saved, ...over };
  getPolicy.mockResolvedValue(policy);
  (ssoApi.getConfig as jest.Mock).mockResolvedValue({ enabled: stored.oidc ?? false });
  (signInApi.getJwt as jest.Mock).mockResolvedValue({ enabled: stored.jwt ?? false, providers: [] });
  const onSaved = jest.fn();
  function Page() {
    const [current, setCurrent] = useState(policy);
    onSaved.mockImplementation(setCurrent);
    return <PolicySection saved={current} onSaved={onSaved} jwtEnabled={stored.jwt} />;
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

test('one press on Save saves, although the typed email brings up a warning', async () => {
  const { user } = setup();
  await user.type(screen.getByLabelText('Allowed emails'), 'bo@example.org');
  await user.pointer({ keys: '[MouseLeft>]', target: save() });
  // It would move the button from under the pointer.
  expect(screen.queryByText(/always be refused/)).not.toBeInTheDocument();
  await user.pointer('[/MouseLeft]');
  expect(screen.getByText(/always be refused/)).toBeInTheDocument();
  expect(updatePolicy).toHaveBeenCalledWith(expect.objectContaining({ allowedEmails: ['bo@example.org'] }));
});

describe('the note that people who came in through the proxy are signed out', () => {
  const note = () => screen.queryByText(/came in through the proxy.*next refresh.*15 minutes.*owners/);

  test('when an entry goes, until it is back, in any case', async () => {
    const { user } = setup({ allowedDomains: ['example.com', 'example.org'] }, { jwt: true });
    expect(note()).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove example.org' }));
    expect(note()).toBeInTheDocument();
    await user.type(screen.getByLabelText('Allowed domains'), 'Example.org{Enter}');
    expect(note()).not.toBeInTheDocument();
  });

  // Force SSO can end those too, for example when its domains change.
  test('claims nothing about sessions from OIDC or a password', async () => {
    const { user } = setup({ forceSSO: true }, { jwt: true });
    await user.type(screen.getByLabelText('Allowed domains'), 'example.org{Enter}');
    await user.click(screen.getByRole('button', { name: 'Remove example.com' }));
    expect(note()).toHaveTextContent('This note is only about the two lists.');
    expect(note()).not.toHaveTextContent(/OIDC|password|not affected/);
  });

  test('when the first entry ends "everyone"', async () => {
    const { user } = setup({}, { jwt: true });
    await user.type(screen.getByLabelText('Allowed emails'), 'ana@example.com{Enter}');
    expect(note()).toBeInTheDocument();
  });

  test('not when the last entry goes, because then everyone may sign in', async () => {
    const { user } = setup({}, { jwt: true });
    await user.click(screen.getByRole('button', { name: 'Remove example.com' }));
    expect(note()).not.toBeInTheDocument();
  });

  test('not when JWT sign-in is off, but also when that is unknown', async () => {
    const two = { allowedDomains: ['example.com', 'example.org'] };
    const { user } = setup(two, { jwt: false });
    await user.click(screen.getByRole('button', { name: 'Remove example.org' }));
    expect(note()).not.toBeInTheDocument();
    cleanup();
    setup(two);
    await user.click(screen.getByRole('button', { name: 'Remove example.org' }));
    expect(note()).toBeInTheDocument();
  });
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

test.each([
  ['no answer', new Error('Network Error')],
  ['a 502 from the frontend', { response: { status: 502, data: { error: 'Backend unavailable' } } }],
])('after %s, says that the save is not certain', async (_, error) => {
  const { user } = setup();
  updatePolicy.mockRejectedValue(error);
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
    const { user } = setup({}, { jwt: false });
    (signInApi.getJwt as jest.Mock).mockResolvedValue({ enabled: true, providers: [] }); // another owner turned it on
    await user.click(screen.getByLabelText('Force SSO'));
    await user.click(save());
    await waitFor(() => expect(confirm).toHaveBeenCalled());
  });
});

describe('when the stored policy is not what the page shows', () => {
  const stored = { ...saved, allowedDomains: ['example.com', 'example.org'], allowedEmails: ['ana@example.com', 'bo@example.com'] };

  test.each<[string, Partial<SignInPolicyView>]>([
    ['a domain was added', { allowedDomains: ['example.com', 'example.org', 'example.net'] }],
    ['a domain was removed', { allowedDomains: ['example.com'] }],
    ['an email was replaced', { allowedEmails: ['ana@example.com', 'cy@example.com'] }],
    ['Auto-register was turned off', { autoRegister: false }],
    ['Force SSO was turned on', { forceSSO: true }],
  ])('saves nothing, says so and keeps the edits: %s', async (_, change) => {
    const { user, onSaved } = setup(stored, { jwt: true });
    getPolicy.mockResolvedValue({ ...stored, ...change });
    await user.click(screen.getByLabelText('Force SSO'));
    await user.type(screen.getByLabelText('Allowed domains'), 'mine.example.com{Enter}');
    await user.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing was saved.*changed since you opened this page.*Reload/);
    expect(updatePolicy).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByText('mine.example.com')).toBeInTheDocument();
    expect(screen.getByLabelText('Force SSO')).toBeChecked();
  });

  // The question can stay open for minutes.
  test('does not overwrite a change made while the Force SSO question is open', async () => {
    const { user } = setup(stored, { jwt: true });
    confirm.mockImplementation(() => {
      getPolicy.mockResolvedValue({ ...stored, allowedDomains: ['example.com'] });
      return true;
    });
    await user.click(screen.getByLabelText('Force SSO'));
    await user.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing was saved.*changed since you opened this page.*Reload/);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(updatePolicy).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Force SSO')).toBeChecked();
  });

  test('is not read when the answer to the Force SSO question is no', async () => {
    const { user } = setup(stored, { jwt: true });
    let readsBefore = -1;
    confirm.mockImplementation(() => {
      readsBefore = getPolicy.mock.calls.length;
      return false;
    });
    await user.click(screen.getByLabelText('Force SSO'));
    await user.click(save());

    await waitFor(() => expect(save()).toHaveTextContent('Save'));
    // Once, to word the question.
    expect(readsBefore).toBe(1);
    expect(getPolicy).toHaveBeenCalledTimes(1);
    expect(updatePolicy).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('saves when only the order differs, or whether an owner has a password', async () => {
    const { user } = setup(stored);
    getPolicy.mockResolvedValue({
      ...stored,
      allowedDomains: ['example.org', 'example.com'],
      allowedEmails: ['bo@example.com', 'ana@example.com'],
      hasPasswordOwner: false,
    });
    await user.click(save());
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
  });

  test('a second save compares with what the first one stored', async () => {
    const { user } = setup();
    updatePolicy.mockImplementation(async (policy) => {
      const now = { ...policy, hasPasswordOwner: true };
      getPolicy.mockResolvedValue(now);
      return now;
    });
    for (const email of ['ana@example.com', 'bo@example.com']) {
      await user.type(screen.getByLabelText('Allowed emails'), `${email}{Enter}`);
      await user.click(save());
      await screen.findByText('Saved.');
    }
    expect(updatePolicy).toHaveBeenCalledTimes(2);
  });

  test('saves nothing when it can not be read, and says so', async () => {
    const { user } = setup({}, { jwt: true });
    getPolicy.mockRejectedValue({ response: { status: 500, data: { error: 'no' } } });
    await user.click(screen.getByLabelText('Force SSO'));
    await user.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing was saved.*could not be read/);
    expect(updatePolicy).not.toHaveBeenCalled();

    getPolicy.mockResolvedValue(saved);
    await user.click(save());
    await waitFor(() => expect(updatePolicy).toHaveBeenCalledTimes(1));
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
