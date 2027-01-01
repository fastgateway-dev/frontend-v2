import { useRef, useState } from 'react';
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
interface HarnessProps {
  start?: JwtProvider;
  others?: JwtProvider[];
  openerGoesOff?: boolean;
}
function Harness({ start, others = [], openerGoesOff }: HarnessProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <>
      {/* As on the page: a click on text goes to the nearest parent that takes the focus. */}
      <section tabIndex={-1} aria-label="Behind">
        <h2 tabIndex={-1} ref={heading}>
          List
        </h2>
        <button onClick={() => setIsOpen(true)} disabled={wasOpen && openerGoesOff}>
          Open
        </button>
        <button>Remove</button>
        {isOpen && (
          <JwtProviderModal
            provider={start}
            others={others}
            fallbackFocus={heading}
            onClose={() => {
              setIsOpen(false);
              setWasOpen(true);
            }}
            onDone={onDone}
          />
        )}
      </section>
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

test.each(['the dialog itself', 'the page'])('Tab and Shift+Tab stay inside after a click on text, from %s', async (from) => {
  const user = await setup({ start: provider });
  const dialog = screen.getByRole('dialog');
  const clickText = async () => {
    if (from === 'the page') {
      await user.click(dialog.parentElement!); // the space around it takes no focus
      expect(dialog).not.toContainElement(document.activeElement as HTMLElement);
    } else {
      await user.click(screen.getByText(/Nothing is saved until/));
      expect(dialog).toHaveFocus();
    }
  };
  await clickText();
  await user.tab();
  expect(screen.getByLabelText('Label')).toHaveFocus();
  await clickText();
  await user.tab({ shift: true });
  expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus();
});

test('the page behind is inert while the dialog is open, and only then', async () => {
  const user = await setup({ start: provider });
  const behind = screen.getByRole('region', { name: 'Behind' });
  expect(behind.closest('[inert]')).not.toBeNull();
  expect(screen.getByRole('dialog').closest('[inert]')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.querySelector('[inert]')).toBeNull();
});

test('gives the focus to the fallback when the opener cannot take it', async () => {
  const user = await setup({ start: provider, openerGoesOff: true });
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('heading', { name: 'List' })).toHaveFocus();
});
