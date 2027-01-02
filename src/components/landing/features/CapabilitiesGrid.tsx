import type { Capability } from '@/pages/features/data/featurePageTypes';
import { CapabilityCard } from './CapabilityCard';

interface CapabilitiesGridProps {
  capabilities: Capability[];
}

export const CapabilitiesGrid = ({ capabilities }: CapabilitiesGridProps) => {
  return (
    <dl className="divide-y border-y">
      {capabilities.map((cap) => (
        <CapabilityCard key={cap.name} {...cap} />
      ))}
    </dl>
  );
};
