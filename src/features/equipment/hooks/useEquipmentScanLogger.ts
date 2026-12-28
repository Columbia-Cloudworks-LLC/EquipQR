import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useCreateScan } from '@/features/equipment/hooks/useEquipment';
import { userLimitsSensitivePi } from '@/features/equipment/services/equipmentQRPermissions';
import type { Equipment } from '@/features/equipment/services/EquipmentService';

type UseEquipmentScanLoggerParams = {
  equipmentId: string | undefined;
  organizationId: string | undefined;
  scanLocationCollectionEnabled: boolean | undefined;
  isQRScan: boolean;
  equipment: Equipment | null | undefined;
};

async function scanLocation(userId: string): Promise<string | undefined> {
  try {
    if (!navigator.geolocation || await userLimitsSensitivePi(userId)) return;
    const position = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 5000,
        maximumAge: 300000,
      });
    });
    // The person may have changed their preference while the prompt was open.
    if (await userLimitsSensitivePi(userId)) return;
    return `${position.coords.latitude.toFixed(6)}, ${position.coords.longitude.toFixed(6)}`;
  } catch {
    // An unavailable preference or denied device permission permits a location-free scan only.
    return undefined;
  }
}

export function useEquipmentScanLogger({
  equipmentId,
  organizationId,
  scanLocationCollectionEnabled,
  isQRScan,
  equipment,
}: UseEquipmentScanLoggerParams) {
  const { user } = useAuth();
  const { mutateAsync: createScan } = useCreateScan(organizationId || '');
  const logged = useRef<string | null>(null);
  const userId = user?.id;
  const loadedId = equipment?.id;

  useEffect(() => {
    if (!isQRScan || !equipmentId || !organizationId || !userId || loadedId !== equipmentId) return;
    const key = [userId, organizationId, equipmentId].join('/');
    if (logged.current === key) return;
    let cancelled = false;
    const log = async () => {
      const location = scanLocationCollectionEnabled === true ? await scanLocation(userId) : undefined;
      if (cancelled || logged.current === key) return;
      logged.current = key;
      await createScan({
        equipmentId,
        includeProfile: false,
        ...(location ? { location } : {}),
        notes: location ? 'QR code scan with location' : 'QR code scan',
      });
    };
    void log().catch(() => {
      if (!cancelled) toast.error('Failed to log scan');
    });
    return () => { cancelled = true; };
  }, [createScan, equipmentId, isQRScan, loadedId, organizationId, scanLocationCollectionEnabled, userId]);
}
