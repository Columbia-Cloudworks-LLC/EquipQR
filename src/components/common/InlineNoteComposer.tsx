import React, { useState, useRef, useCallback, useEffect } from 'react';
import { format } from 'date-fns';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Image, Lock, LockOpen, X } from 'lucide-react';
import { toast } from 'sonner';
import { DATE_TIME_DISPLAY_FORMAT } from '@/config/date-formats';
import { cn } from '@/lib/utils';
import { handleDragActiveState } from '@/components/common/drag-active-handlers';
import { useFileObjectUrlPreview } from '@/components/common/useFileObjectUrlPreview';
import { logger } from '@/utils/logger';

/** Tallest the note box grows before it scrolls. */
const MAX_TEXTAREA_HEIGHT_PX = 192;

// Image Thumbnail Component with proper cleanup
const ImageThumbnail: React.FC<{
  file: File;
  onRemove: () => void;
  disabled?: boolean;
}> = ({ file, onRemove, disabled }) => {
  const previewUrl = useFileObjectUrlPreview(file);

  if (!previewUrl) return null;

  return (
    <div className="relative shrink-0 group">
      <div className="relative w-14 h-14 rounded-md border border-input bg-muted">
        <img
          src={previewUrl}
          alt={file.name}
          className="w-full h-full rounded-md object-cover"
        />
        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={onRemove}
          disabled={disabled}
          className="absolute -top-1 -right-1 h-5 w-5 rounded-full p-0 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
          title="Remove image"
          aria-label="Remove image"
        >
          <X className="h-3 w-3" />
        </Button>
      </div>
    </div>
  );
};

export interface InlineNoteComposerProps {
  /** Note text value */
  value: string;
  /** Callback when note text changes */
  onChange: (value: string) => void;
  /** Callback when form is submitted */
  onSubmit: (data: {
    content: string;
    images: File[];
    machineHours?: number;
    isPrivate?: boolean;
  }) => Promise<void> | void;
  /** Currently attached images */
  attachedImages?: File[];
  /** Callback when images are added */
  onImagesAdd?: (files: File[]) => void;
  /** Callback when an image is removed */
  onImageRemove?: (index: number) => void;
  /** Whether private note toggle should be shown */
  showPrivateToggle?: boolean;
  /** Whether machine hours input should be shown */
  showMachineHours?: boolean;
  /** Whether the form is disabled */
  disabled?: boolean;
  /** Whether the form is submitting */
  isSubmitting?: boolean;
  /** Placeholder text for the textarea */
  placeholder?: string;
  /** Maximum number of images allowed */
  maxImages?: number;
  /** Accepted image file types */
  acceptedImageTypes?: string[];
  /** Maximum file size in bytes (default: 10MB) */
  maxFileSize?: number;
  /** User display name for fallback message when pasting images without text */
  userDisplayName?: string;
  /** When incremented, opens the hidden file input (e.g. mobile Photo action) */
  requestAttachTrigger?: number;
}

const InlineNoteComposer: React.FC<InlineNoteComposerProps> = ({
  value,
  onChange,
  onSubmit,
  attachedImages = [],
  onImagesAdd,
  onImageRemove,
  showPrivateToggle = false,
  showMachineHours = false,
  disabled = false,
  isSubmitting = false,
  placeholder = 'Write a note...',
  maxImages = 5,
  acceptedImageTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
  maxFileSize = 10 * 1024 * 1024, // 10MB
  userDisplayName,
  requestAttachTrigger,
}) => {
  const [machineHours, setMachineHours] = useState('');
  const [isPrivate, setIsPrivate] = useState<boolean>(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Ref to track latest value to avoid stale closures in paste handler
  const valueRef = useRef(value);
  valueRef.current = value;

  const handleFilesAdd = useCallback((files: File[]) => {
    const validFiles: File[] = [];
    
    for (const file of files) {
      // Check file type
      if (!acceptedImageTypes.includes(file.type)) {
        toast.error(`${file.name} is not a supported image format`);
        continue;
      }
      
      // Check file size
      if (file.size > maxFileSize) {
        toast.error(`${file.name} is too large. Maximum size is ${(maxFileSize / 1024 / 1024).toFixed(0)}MB`);
        continue;
      }
      
      validFiles.push(file);
    }

    if (validFiles.length === 0) return;

    const totalFiles = attachedImages.length + validFiles.length;
    if (totalFiles > maxImages) {
      toast.error(`Maximum ${maxImages} images allowed`);
      return;
    }

    onImagesAdd?.(validFiles);
  }, [attachedImages.length, maxImages, acceptedImageTypes, maxFileSize, onImagesAdd]);

  const handleFileSelect = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    handleFilesAdd(files);
    // Reset input so same file can be selected again
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [handleFilesAdd]);

  const handleDrag = useCallback((e: React.DragEvent) => {
    handleDragActiveState(e, setDragActive);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    const files = Array.from(e.dataTransfer.files);
    handleFilesAdd(files);
  }, [handleFilesAdd]);

  const handlePaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    // Don't process paste when disabled
    if (disabled || isSubmitting) return;

    const clipboardData = e.clipboardData;
    if (!clipboardData) return;

    // Extract image files from clipboard
    const imageFiles: File[] = [];
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          // Normalize filename for clipboard images (often have empty or generic names)
          const normalizedFile = file.name && file.name !== 'image.png'
            ? file
            : new File([file], `pasted-image-${Date.now()}.${file.type.split('/')[1] || 'png'}`, { type: file.type });
          imageFiles.push(normalizedFile);
        }
      }
    }

    // If no images in clipboard, allow default text paste
    if (imageFiles.length === 0) return;

    // Prevent default paste behavior when images are present
    e.preventDefault();

    // Extract text from clipboard
    const pastedText = clipboardData.getData('text/plain');

    // Add images via existing handler (validates type, size, maxImages)
    handleFilesAdd(imageFiles);

    // Use ref to get latest value, avoiding stale closure if user pastes twice quickly
    const currentValue = valueRef.current;

    // Handle text content
    if (pastedText) {
      // Append text with proper line break if needed
      const separator = currentValue && !currentValue.endsWith('\n') ? '\n' : '';
      onChange(currentValue + separator + pastedText);
    } else if (userDisplayName) {
      // Generate fallback string when pasting images only (no text)
      const imageCount = imageFiles.length;
      const timestamp = format(new Date(), DATE_TIME_DISPLAY_FORMAT);
      const fallbackText = imageCount === 1
        ? `Image uploaded on ${timestamp} by ${userDisplayName}`
        : `${imageCount} images uploaded on ${timestamp} by ${userDisplayName}`;
      
      // Only set fallback if note is currently empty
      if (!currentValue.trim()) {
        onChange(fallbackText);
      }
    }
  }, [disabled, isSubmitting, handleFilesAdd, onChange, userDisplayName]);

  const handleRemoveImage = useCallback((index: number) => {
    onImageRemove?.(index);
  }, [onImageRemove]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validate that either content or images are provided
    if (!value.trim() && attachedImages.length === 0) {
      toast.error('Please enter note content or attach images');
      return;
    }

    try {
      await onSubmit({
        content: value.trim(),
        images: attachedImages,
        machineHours: showMachineHours ? Number(machineHours) : undefined,
        isPrivate: showPrivateToggle ? isPrivate : undefined,
      });
      
      // Reset form after successful submit
      setMachineHours('');
      setIsPrivate(false);
    } catch (error) {
      // Error handling is done by parent component
      logger.error('Failed to submit note', error);
    }
  }, [value, attachedImages, machineHours, isPrivate, showMachineHours, showPrivateToggle, onSubmit]);

  const handleAttachClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  useEffect(() => {
    if (requestAttachTrigger != null && requestAttachTrigger > 0) {
      handleAttachClick();
    }
  }, [requestAttachTrigger, handleAttachClick]);

  // Grow with the text up to a cap, so an empty composer stays one line tall.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_TEXTAREA_HEIGHT_PX)}px`;
  }, [value]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  }, []);

  const isBusy = disabled || isSubmitting;
  const canSubmit = !isBusy && (value.trim().length > 0 || attachedImages.length > 0);

  return (
    <form onSubmit={handleSubmit}>
      {/* One box: text, staged thumbnails and the action toolbar. The whole box is the drop target. */}
      <div
        className={cn(
          'rounded-lg border bg-card transition-colors focus-within:ring-1 focus-within:ring-ring',
          dragActive && 'border-primary bg-primary/5',
          disabled && 'opacity-50'
        )}
        onDragEnter={handleDrag}
        onDragLeave={handleDrag}
        onDragOver={handleDrag}
        onDrop={handleDrop}
      >
        <Textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
          placeholder={dragActive ? 'Drop images to attach' : placeholder}
          disabled={isBusy}
          rows={1}
          className="max-h-48 min-h-10 resize-none border-0 bg-transparent px-3 py-2.5 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
          aria-label="Note content"
        />

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={acceptedImageTypes.join(',')}
          onChange={handleFileSelect}
          disabled={isBusy}
          className="hidden"
        />

        {/* Thumbnail strip: only takes space once images are staged */}
        {attachedImages.length > 0 && (
          <div className="flex gap-2 overflow-x-auto px-3 pb-2 pt-1">
            {attachedImages.map((file, index) => (
              <ImageThumbnail
                key={`${file.name}-${file.size}-${file.lastModified}`}
                file={file}
                onRemove={() => handleRemoveImage(index)}
                disabled={isBusy}
              />
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1 border-t border-border/50 px-1.5 py-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleAttachClick}
            disabled={isBusy || attachedImages.length >= maxImages}
            className="h-8 gap-1.5 px-2 text-muted-foreground"
            title="Attach images (or drop / paste them)"
            aria-label="Attach images"
          >
            <Image className="h-4 w-4" aria-hidden />
            <span className="hidden text-xs sm:inline">Attach Photo</span>
          </Button>

          {showPrivateToggle && (
            <button
              type="button"
              id="private-note"
              aria-label={isPrivate ? 'Private. Make shared' : 'Shared. Make private'}
              title="Private notes are only visible to your team"
              onClick={() => setIsPrivate((prev) => !prev)}
              disabled={isBusy}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors max-md:h-11',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
                isPrivate
                  ? 'bg-warning/15 text-warning'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {isPrivate ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <LockOpen className="h-3.5 w-3.5" aria-hidden />}
              <span className="font-semibold">{isPrivate ? 'Private' : 'Shared'}</span>
              <span className="underline underline-offset-2">{isPrivate ? 'Make shared' : 'Make private'}</span>
            </button>
          )}

          {showMachineHours && (
            <div className="flex items-center gap-1.5 pl-1">
              <Label htmlFor="machine-hours" className="text-xs text-muted-foreground whitespace-nowrap">
                Machine Hours:
              </Label>
              <Input
                id="machine-hours"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                placeholder="0.0"
                value={machineHours}
                onChange={(e) => setMachineHours(e.target.value)}
                disabled={isBusy}
                className="h-8 w-20"
              />
            </div>
          )}

          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-[11px] text-muted-foreground md:inline" aria-hidden>
              Ctrl/⌘ + Enter
            </span>
            <Button type="submit" disabled={!canSubmit} size="sm" className="h-8">
              {isSubmitting ? 'Adding...' : 'Add Note'}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
};

export default InlineNoteComposer;

