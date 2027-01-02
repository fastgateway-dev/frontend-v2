import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import WafPolicyForm from './WafPolicyForm';
import { EG110_NOTE_NEEDS, OPEN_GATE, type FeatureGate } from '@/lib/utils/eg110-gates';
import type { WafPolicyConfig } from '@/types';

const CLOSED: FeatureGate = { available: false, note: EG110_NOTE_NEEDS };
const LABEL = /share one WAF VM/i;

const onChange = jest.fn();
const latest = (): WafPolicyConfig | undefined => onChange.mock.lastCall?.[0];

beforeEach(() => onChange.mockClear());

function Form({ initial, gate }: { initial?: WafPolicyConfig; gate: FeatureGate }) {
  const [value, setValue] = useState(initial);
  const change = (next: WafPolicyConfig | undefined) => {
    onChange(next);
    setValue(next);
  };
  return <WafPolicyForm value={value} onChange={change} vmSharingGate={gate} />;
}

test('sharing is off when the WAF is turned on', () => {
  render(<Form gate={OPEN_GATE} />);
  fireEvent.click(screen.getByLabelText('Enable WAF Protection'));
  expect(screen.getByLabelText(LABEL)).not.toBeChecked();
  expect(latest()).not.toHaveProperty('vmSharingScope');
});

test('ticking sets Namespace, and unticking leaves no trace', () => {
  const initial: WafPolicyConfig = { mode: 'block', paranoiaLevel: 2 };
  render(<Form initial={initial} gate={OPEN_GATE} />);
  fireEvent.click(screen.getByLabelText(LABEL));
  expect(latest()).toEqual({ ...initial, vmSharingScope: 'Namespace' });
  fireEvent.click(screen.getByLabelText(LABEL));
  // The edit page compares JSON to find changes.
  expect(JSON.stringify(latest())).toBe(JSON.stringify(initial));
});

test('the form says what a crash does', () => {
  render(<Form initial={{ mode: 'block' }} gate={OPEN_GATE} />);
  expect(screen.getByText(/a crash of the shared VM affects all of these routes/i)).toBeInTheDocument();
});

test('without Envoy Gateway 1.10 it is off and says why', () => {
  render(<Form initial={{ mode: 'block' }} gate={CLOSED} />);
  expect(screen.getByLabelText(LABEL)).toBeDisabled();
  expect(screen.getByText(EG110_NOTE_NEEDS)).toBeInTheDocument();
});

test('without Envoy Gateway 1.10 a saved value can be cleared but not set again', () => {
  render(<Form initial={{ mode: 'block', vmSharingScope: 'Namespace' }} gate={CLOSED} />);
  const box = screen.getByLabelText(LABEL);
  expect(box).toBeChecked();
  expect(box).toBeEnabled();
  fireEvent.click(box);
  expect(latest()).not.toHaveProperty('vmSharingScope');
  expect(box).toBeDisabled();
});

test('a new WAF fails open', () => {
  render(<Form gate={OPEN_GATE} />);
  fireEvent.click(screen.getByLabelText('Enable WAF Protection'));
  expect(screen.getByRole('radio', { name: /fail open/i })).toBeChecked();
  expect(latest()?.failStrategy).toBe('FailOpen');
});

test('a WAF saved before the setting existed shows as fail closed, unchanged until picked', () => {
  const initial: WafPolicyConfig = { mode: 'block' };
  render(<Form initial={initial} gate={OPEN_GATE} />);
  expect(screen.getByRole('radio', { name: /fail closed/i })).toBeChecked();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('radio', { name: /fail open/i }));
  expect(latest()).toEqual({ ...initial, failStrategy: 'FailOpen' });
});

test('a stored Policy counts as not shared', () => {
  render(<Form initial={{ mode: 'block', vmSharingScope: 'Policy' }} gate={OPEN_GATE} />);
  expect(screen.getByLabelText(LABEL)).not.toBeChecked();
});
