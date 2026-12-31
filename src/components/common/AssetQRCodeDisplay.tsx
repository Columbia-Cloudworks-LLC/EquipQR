import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useIsMobile } from '@/hooks/use-mobile';
import AssetQRCodePanel from '@/components/common/AssetQRCodePanel';

export interface AssetQRCodeDisplayProps {
  open: boolean;
  onClose: () => void;
  entityId: string;
  entityName?: string;
  identifier?: string;
  title: string;
  /** Screen-reader description prefix, e.g. "equipment" or "inventory item" */
  resourceLabel: string;
  qrCodeUrl: string;
  qrImageAlt: string;
  /** Used when entityName is absent: `${defaultFilenameStem}-qr.{ext}` */
  defaultFilenameStem: string;
  instructionBullets: string[];
  imageLoading?: 'lazy';
  headerExtra?: React.ReactNode;
  footerExtra?: React.ReactNode;
  suppressQrPanel?: boolean;
  onInteractOutside?: (event: Event) => void;
  preventClose?: boolean;
  qrImageTestId?: string;
  urlTestId?: string;
}

const AssetQRCodeDisplay: React.FC<AssetQRCodeDisplayProps> = ({
  open,
  onClose,
  entityId,
  entityName,
  identifier,
  title,
  resourceLabel,
  qrCodeUrl,
  qrImageAlt,
  defaultFilenameStem,
  instructionBullets,
  imageLoading,
  headerExtra,
  footerExtra,
  suppressQrPanel = false,
  onInteractOutside,
  preventClose = false,
  qrImageTestId,
  urlTestId,
}) => {
  const isMobile = useIsMobile();

  return (
    <Dialog
      open={open}
      onOpenChange={(dialogOpen) => {
        if (!dialogOpen && preventClose) return;
        if (!dialogOpen) onClose();
      }}
    >
      <DialogContent
        className={`max-w-md ${isMobile ? 'max-h-[calc(100dvh-2rem)] overflow-y-auto p-4' : ''}`}
        onInteractOutside={onInteractOutside}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere font-medium">
            {entityName || `${resourceLabel} ${entityId}`}
            {identifier && <span className="block text-xs">{identifier}</span>}
          </DialogDescription>
        </DialogHeader>

        {headerExtra}

        {!suppressQrPanel && (
          <AssetQRCodePanel
            entityId={entityId}
            entityName={entityName}
            qrCodeUrl={qrCodeUrl}
            qrImageAlt={qrImageAlt}
            defaultFilenameStem={defaultFilenameStem}
            instructionBullets={instructionBullets}
            imageLoading={imageLoading}
            showCloseButton
            onClose={onClose}
            qrImageTestId={qrImageTestId}
            urlTestId={urlTestId}
          />
        )}

        {footerExtra}
      </DialogContent>
    </Dialog>
  );
};

export default AssetQRCodeDisplay;
