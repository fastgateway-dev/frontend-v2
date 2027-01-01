import { render, screen } from '@testing-library/react';
import { EG110GateNote } from './eg110-gate-note';
import { EG110_NOTE_NEEDS } from '@/lib/utils/eg110-gates';

test('renders the note text when the gate has a note', () => {
  render(<EG110GateNote gate={{ available: false, note: EG110_NOTE_NEEDS }} />);
  expect(screen.getByTestId('eg110-gate-note')).toHaveTextContent(EG110_NOTE_NEEDS);
});

test('renders nothing when the note is null', () => {
  render(<EG110GateNote gate={{ available: true, note: null }} />);
  expect(screen.queryByTestId('eg110-gate-note')).not.toBeInTheDocument();
});
