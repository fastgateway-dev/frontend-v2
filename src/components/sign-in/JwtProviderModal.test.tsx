import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JwtProvider } from '@/types';
import { JwtProviderModal } from './JwtProviderModal';

const provider: JwtProvider = {
  label: 'Teleport',
  header: 'Teleport-Jwt-Assertion',
  issuer: 'teleport.example.com',
  audience: 'http://fastgateway.example.com',
  jwksUrl: 'https://teleport.example.com/.well-known/jwks.json',
  emailClaim: 'username',
};

const onDone = jest.fn();
function Harness({ start, others = [] }: { start?: JwtProvider; others?: JwtProvider[] }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button onClick={() => setIsOpen(true)}>Open</button>
      {isOpen && (
        <JwtProviderModal provider={start} others={others} onClose={() => setIsOpen(false)} onDone={onDone} />
      )}
    </>
  );
}
const setup = async (props: React.ComponentProps<typeof Harness> = {}) => {
  const user = userEvent.setup();
  render(<Harness {...props} />);
  await user.click(screen.getByRole('button', { name: 'Open' }));
  return user;
};

beforeEach(() => onDone.mockReset());

test('says that the email claim must be one people cannot edit', async () => {
  await setup();
  expect(screen.getByLabelText('Email claim')).toHaveAccessibleDescription(/can't change.*in the proxy/);
});

test('hands over the trimmed values', async () => {
  const user = await setup({ start: provider });
  expect(screen.getByRole('dialog', { name: 'Edit provider' })).toBeInTheDocument();
  await user.type(screen.getByLabelText('Header'), '  ');
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(onDone).toHaveBeenCalledWith(provider);
});

test('shows each problem at its field, goes to the first, and hands over nothing', async () => {
  const user = await setup({ others: [provider] });
  await user.type(screen.getByLabelText('Header'), 'cookie');
  await user.type(screen.getByLabelText('Issuer'), 'teleport.example.com');
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(onDone).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Header')).toHaveFocus();
  expect(screen.getByLabelText('Header')).toHaveAccessibleDescription(/Authorization or Cookie/);
  expect(screen.getByLabelText('Issuer')).toHaveAccessibleDescription(/already has this issuer/);
  expect(screen.getByLabelText('Audience')).toBeInvalid();
  expect(screen.getByLabelText('Label')).toBeValid();
});

test('takes the focus, keeps it, and gives it back', async () => {
  const user = await setup({ start: provider });
  expect(screen.getByLabelText('Label')).toHaveFocus();
  await user.tab({ shift: true });
  expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus();
  await user.tab();
  expect(screen.getByLabelText('Label')).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
});
