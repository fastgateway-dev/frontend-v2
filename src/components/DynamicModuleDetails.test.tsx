import { render, screen } from '@testing-library/react';
import { DynamicModuleCheckNote, DynamicModuleDetails } from './DynamicModuleDetails';

test('shows what is configured', () => {
  render(<DynamicModuleDetails module={{ url: 'https://example.com/m.so', sha256: 'a'.repeat(64), filterName: 'auth', config: '{"a":1}' }} stopped />);
  for (const text of ['https://example.com/m.so', 'a'.repeat(64), 'auth', '{"a":1}', 'Stopped by an admin']) {
    expect(screen.getByText(text)).toBeInTheDocument();
  }
  // It is a download someone typed in, not a page to open.
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

test('leaves out what is not set', () => {
  render(<DynamicModuleDetails module={{ url: 'https://example.com/m.so', sha256: 'a'.repeat(64) }} />);
  expect(screen.queryByText('Filter name')).not.toBeInTheDocument();
  expect(screen.queryByText('Config')).not.toBeInTheDocument();
  expect(screen.queryByText('Stopped by an admin')).not.toBeInTheDocument();
});

test('the check shows the size and the CPU type', () => {
  render(<DynamicModuleCheckNote check={{ sizeBytes: 3 * 1024 * 1024, arch: 'arm64' }} />);
  expect(screen.getByText(/3\.0 MiB/)).toHaveTextContent('arm64');
});

test('the check shows why the file could not be checked', () => {
  render(<DynamicModuleCheckNote check={{ warning: "FastGateway couldn't reach this URL." }} />);
  expect(screen.getByText(/couldn't reach this URL/)).toBeInTheDocument();
});

test('no check, no note', () => {
  const { container } = render(<DynamicModuleCheckNote />);
  expect(container).toBeEmptyDOMElement();
});
