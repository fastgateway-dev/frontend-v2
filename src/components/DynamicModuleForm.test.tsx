import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import DynamicModuleForm from './DynamicModuleForm';
import { OPEN_GATE, type FeatureGate } from '@/lib/utils/eg110-gates';
import type { DynamicModuleExtensionConfig } from '@/types';

const onChange = jest.fn();
const ENABLE = 'Enable Dynamic Module';
const SAVED: DynamicModuleExtensionConfig = { url: 'https://example.com/m.so', sha256: 'a'.repeat(64) };
const TOO_OLD: FeatureGate = { available: false, note: 'Needs Envoy Gateway 1.8 or later.' };

function Form({ initial, gate = OPEN_GATE, stoppedSha256, scope = 'route' }: {
  initial?: DynamicModuleExtensionConfig; gate?: FeatureGate; stoppedSha256?: string; scope?: 'route' | 'domain';
}) {
  const [value, setValue] = useState(initial);
  const change = (next: DynamicModuleExtensionConfig | undefined) => {
    onChange(next);
    setValue(next);
  };
  return <DynamicModuleForm value={value} onChange={change} gate={gate} stoppedSha256={stoppedSha256} scope={scope} />;
}

test('fills in all four fields', () => {
  render(<Form />);
  fireEvent.click(screen.getByLabelText(ENABLE));
  const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type(/^URL/, 'https://example.com/m.so');
  type(/^SHA-256/, 'b'.repeat(64));
  type(/^Filter name/, 'auth');
  type(/^Config/, '{"a":1}');
  expect(onChange).toHaveBeenLastCalledWith({
    url: 'https://example.com/m.so', sha256: 'b'.repeat(64), filterName: 'auth', config: '{"a":1}',
  });
});

test('emptied optional fields leave no trace', () => {
  render(<Form initial={{ ...SAVED, filterName: 'x', config: '{}' }} />);
  fireEvent.change(screen.getByLabelText(/^Filter name/), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText(/^Config/), { target: { value: '' } });
  // The edit page compares JSON to find changes.
  expect(JSON.stringify(onChange.mock.lastCall?.[0])).toBe(JSON.stringify(SAVED));
});

test('says when the config is not valid JSON', () => {
  render(<Form initial={{ ...SAVED, config: '{"a":1}' }} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/^Config/), { target: { value: '{a' } });
  expect(screen.getByRole('alert')).toHaveTextContent('This is not valid JSON.');
  expect(screen.getByLabelText(/^Config/)).toBeInvalid();
});

test('explains the risks', () => {
  render(<Form initial={SAVED} />);
  expect(screen.getByText(/runs inside Envoy.*every route on it is affected/)).toBeInTheDocument();
  expect(screen.getByText(/requests pass through without the module.*sign-in checks or as a firewall/)).toBeInTheDocument();
  expect(screen.getByText(/Keep the file online/)).toBeInTheDocument();
  expect(screen.getByText(/contains a token/)).toBeInTheDocument();
  expect(screen.getByText(/one CPU type/)).toBeInTheDocument();
  expect(screen.queryByText(/without approval/)).not.toBeInTheDocument();
});

test('on a domain it also says that it skips approval and some routes', () => {
  render(<Form initial={SAVED} scope="domain" />);
  expect(screen.getByText(/live as soon as you save, without approval/)).toBeInTheDocument();
  expect(screen.getByText(/routes that have their own extensions or WAF/)).toBeInTheDocument();
});

test('cannot be added on an Envoy Gateway that is too old', () => {
  render(<Form gate={TOO_OLD} />);
  expect(screen.getByLabelText(ENABLE)).toBeDisabled();
  expect(screen.getByText('Needs Envoy Gateway 1.8 or later.')).toBeInTheDocument();
});

test('a saved module can still be removed there, but not changed or added back', () => {
  render(<Form initial={SAVED} gate={TOO_OLD} />);
  expect(screen.getByLabelText(/^URL/)).toBeDisabled();
  const box = screen.getByLabelText(ENABLE);
  expect(box).toBeEnabled();
  fireEvent.click(box);
  expect(onChange).toHaveBeenLastCalledWith(undefined);
  expect(box).toBeDisabled();
});

test('says that an admin stopped the saved module', () => {
  render(<Form initial={SAVED} stoppedSha256={SAVED.sha256} />);
  expect(screen.getByText('Stopped by an admin')).toBeInTheDocument();
  expect(screen.getByText(/can't save with this file/)).toBeInTheDocument();
});

test('another file is not stopped', () => {
  render(<Form initial={SAVED} stoppedSha256={SAVED.sha256} />);
  fireEvent.change(screen.getByLabelText(/^SHA-256/), { target: { value: 'c'.repeat(64) } });
  expect(screen.queryByText('Stopped by an admin')).not.toBeInTheDocument();
});
