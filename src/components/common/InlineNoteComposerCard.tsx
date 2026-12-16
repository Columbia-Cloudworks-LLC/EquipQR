import React from 'react';
import { Button } from '@/components/ui/button';
import InlineNoteComposer from '@/components/common/InlineNoteComposer';
import { OfflineFormBanner } from '@/features/offline-queue/components/OfflineFormBanner';
import type { NoteSubmitPayload } from '@/components/common/noteSubmitTypes';

export interface InlineNoteComposerCardProps {
  title: string;
  showCancel: boolean;
  onCancel: () => void;
  cardClassName?: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (data: NoteSubmitPayload) => void | Promise<void>;
  attachedImages: File[];
  onImagesAdd: (files: File[]) => void;
  onImageRemove: (index: number) => void;
  showPrivateToggle: boolean;
  showMachineHours?: boolean;
  disabled?: boolean;
  isSubmitting?: boolean;
  placeholder?: string;
  userDisplayName?: string;
  requestAttachTrigger?: number;
}

export const InlineNoteComposerCard: React.FC<InlineNoteComposerCardProps> = ({
  title,
  showCancel,
  onCancel,
  cardClassName,
  value,
  onChange,
  onSubmit,
  attachedImages,
  onImagesAdd,
  onImageRemove,
  showPrivateToggle,
  showMachineHours = true,
  disabled,
  isSubmitting,
  placeholder,
  userDisplayName,
  requestAttachTrigger,
}) => (
  <section className={cardClassName}>
    <header className="mb-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        {showCancel && (
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      <OfflineFormBanner />
    </header>
    <InlineNoteComposer
      value={value}
      onChange={onChange}
      onSubmit={onSubmit}
      attachedImages={attachedImages}
      onImagesAdd={onImagesAdd}
      onImageRemove={onImageRemove}
      showPrivateToggle={showPrivateToggle}
      showMachineHours={showMachineHours}
      disabled={disabled}
      isSubmitting={isSubmitting}
      placeholder={placeholder}
      userDisplayName={userDisplayName}
      requestAttachTrigger={requestAttachTrigger}
    />
  </section>
);
