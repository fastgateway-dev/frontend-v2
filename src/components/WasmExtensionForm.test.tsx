import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import WasmExtensionForm from './WasmExtensionForm';
import type { WasmExtensionConfig } from '@/types';

const onChange = jest.fn();

function Form({ initial }: { initial?: WasmExtensionConfig }) {
  const [value, setValue] = useState(initial);
  const change = (next: WasmExtensionConfig | undefined) => {
    onChange(next);
    setValue(next);
  };
  return <WasmExtensionForm value={value} onChange={change} />;
}

test('a new module fails closed', () => {
  render(<Form />);
  fireEvent.click(screen.getByLabelText('Enable Wasm Extension'));
  expect(screen.getByLabelText('Fail Open')).not.toBeChecked();
});

test('ticking sets failOpen, and unticking leaves no trace', () => {
  const initial: WasmExtensionConfig = { name: 'f', code: { type: 'Image', image: { url: 'oci://example.com/f:1' } } };
  render(<Form initial={initial} />);
  const box = screen.getByLabelText('Fail Open');
  fireEvent.click(box);
  expect(onChange).toHaveBeenLastCalledWith({ ...initial, failOpen: true });
  fireEvent.click(box);
  // The edit page compares JSON to find changes.
  expect(JSON.stringify(onChange.mock.lastCall?.[0])).toBe(JSON.stringify(initial));
});
