import React from 'react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { QrCode } from 'lucide-react';
import { useOrganization } from '@/contexts/OrganizationContext';
import AssetQRCodePanel from '@/components/common/AssetQRCodePanel';
import { equipmentQRPath, qrFullUrl } from '@/utils/qr';

const ONBOARDING_QR_INSTRUCTIONS = [
  'Download the QR image and print it on a label, or copy the link into your label printer software.',
  'Attach the label to a clean, visible spot on the machine.',
  'Scan the label with your phone and check that it opens this machine.',
];

interface QRCodeOnboardingStepProps {
  equipmentId: string;
  equipmentName: string;
  onFinish: () => void;
  isFinishing?: boolean;
}

export const QRCodeOnboardingStep: React.FC<QRCodeOnboardingStepProps> = ({
  equipmentId,
  equipmentName,
  onFinish,
  isFinishing = false,
}) => {
  const { currentOrganization } = useOrganization();
  const qrCodeUrl = qrFullUrl(equipmentQRPath(equipmentId, currentOrganization?.id));

  return (
    <div className="space-y-6" data-testid="onboarding-step-qr-code">
      <Alert variant="default" className="border-primary/30 bg-primary/5">
        <QrCode className="h-4 w-4" />
        <AlertTitle>Affix the QR code to your equipment</AlertTitle>
        <AlertDescription>
          Print the label now or later from the machine record. Technicians can scan it to open the record and log work.
        </AlertDescription>
      </Alert>

      <AssetQRCodePanel
        entityId={equipmentId}
        entityName={equipmentName}
        qrCodeUrl={qrCodeUrl}
        qrImageAlt={`QR code for ${equipmentName}`}
        defaultFilenameStem={equipmentName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}
        instructionBullets={ONBOARDING_QR_INSTRUCTIONS}
      />

      <div className="flex justify-end">
        <Button onClick={onFinish} disabled={isFinishing} data-testid="onboarding-finish-button">
          {isFinishing ? 'Finishing...' : 'Finish setup'}
        </Button>
      </div>
    </div>
  );
};
