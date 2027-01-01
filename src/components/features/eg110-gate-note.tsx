import type { FeatureGate } from '@/lib/utils/eg110-gates';

export function EG110GateNote({ gate }: { gate: FeatureGate }) {
  if (!gate.note) return null;
  return (
    <p data-testid="eg110-gate-note" className="text-xs text-gray-500">
      {gate.note}
    </p>
  );
}
