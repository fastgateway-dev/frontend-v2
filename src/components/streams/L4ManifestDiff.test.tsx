import { render, screen, within } from '@testing-library/react';
import { L4ManifestDiff } from './L4ManifestDiff';

test('shows the SecurityPolicy section when a side has one', () => {
  render(<L4ManifestDiff routeKind="TCPRoute" proposed={{ route: 'r', sp: 'kind: SecurityPolicy' }} />);
  expect(within(screen.getByTestId('manifest-diff-sp')).getByRole('heading', { name: 'SecurityPolicy' })).toBeInTheDocument();
});

test('hides the SecurityPolicy section when neither side has one', () => {
  render(<L4ManifestDiff routeKind="TCPRoute" current={{ route: 'r' }} proposed={{ route: 'r2' }} />);
  expect(screen.queryByTestId('manifest-diff-sp')).not.toBeInTheDocument();
});
