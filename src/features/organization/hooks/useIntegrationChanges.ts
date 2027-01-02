import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { googleWorkspace } from '@/lib/queryKeys';

const channel = 'equipqr.integration-status';

export function announceIntegrationChange(provider: 'quickbooks' | 'google') {
  if (typeof BroadcastChannel === 'undefined') return;
  const sender = new BroadcastChannel(channel);
  sender.postMessage(provider);
  sender.close();
}

export function useIntegrationChanges() {
  const client = useQueryClient();
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const listener = new BroadcastChannel(channel);
    listener.onmessage = ({ data }) => {
      if (data === 'quickbooks') void client.invalidateQueries({ queryKey: ['quickbooks'] });
      if (data === 'google') {
        void client.invalidateQueries({ queryKey: googleWorkspace.root });
        void client.invalidateQueries({ queryKey: googleWorkspace.onboardingRoot });
      }
    };
    return () => listener.close();
  }, [client]);
}
