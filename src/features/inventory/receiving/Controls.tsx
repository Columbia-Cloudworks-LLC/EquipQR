import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Camera } from 'lucide-react';
import { toast } from 'sonner';
import type { Fields } from './model';

export const input = 'block w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm text-foreground';
export const grid = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3';
export const panel = 'space-y-4 rounded-xl border bg-card p-4 sm:p-5';
export const row = 'flex flex-wrap items-center gap-2';

export function Field({
  label,
  value,
  onChange,
  options,
  type = 'text',
  ...rest
}: {
  label: string;
  value?: string;
  onChange: (s: string) => void;
  options?: string[];
  type?: string;
  placeholder?: string;
  required?: boolean;
  min?: number;
  step?: string;
  disabled?: boolean;
  list?: string;
  maxLength?: number;
}) {
  return (
    <label className="grid min-w-0 content-start gap-1 text-sm font-medium">
      {label}
      {options ? (
        <select
          aria-label={label}
          className={input}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          {...rest}
        >
          {options.map((opt) => (
            <option key={opt} value={opt}>
              {opt || 'Choose…'}
            </option>
          ))}
        </select>
      ) : (
        <input
          aria-label={label}
          className={input}
          type={type}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          {...rest}
        />
      )}
    </label>
  );
}
export function useFields(data: Fields, update: (patch: Fields) => void) {
  return (key: string, label: string, type = 'text', options?: string[]) => (
    <Field
      key={key}
      label={label}
      type={type}
      value={data[key]}
      options={options}
      onChange={(v) => update({ [key]: v })}
      {...(type === 'number' ? { min: 0, step: 'any' } : {})}
    />
  );
}
export function Check({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Scanner({ onScan, automatic = false }: { automatic?: boolean; onScan: (s: string) => void }) {
  const [open, setOpen] = useState(automatic);
  const video = useRef<HTMLVideoElement>(null);
  const callback = useRef(onScan);
  useEffect(() => {
    callback.current = onScan;
  }, [onScan]);
  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    const start = async () => {
      const { MultiFormatReader, BinaryBitmap, HybridBinarizer, RGBLuminanceSource } = await import(
        '@zxing/library'
      );
      if (stopped) return;
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
      const camera = video.current;
      if (stopped || !camera) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      camera.srcObject = stream;
      await camera.play();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw Error('Camera unavailable');
      const reader = new MultiFormatReader();
      const tick = () => {
        if (stopped) return;
        const w = (canvas.width = Math.min(camera.videoWidth, 1024));
        const h = (canvas.height = Math.round((w * camera.videoHeight) / camera.videoWidth));
        if (w && h) {
          ctx.drawImage(camera, 0, 0, w, h);
          const pixels = ctx.getImageData(0, 0, w, h).data;
          const gray = new Uint8ClampedArray(w * h);
          for (let i = 0; i < gray.length; i++)
            gray[i] = (pixels[i * 4] + 2 * pixels[i * 4 + 1] + pixels[i * 4 + 2]) >> 2;
          let result = '';
          try {
            result = reader
              .decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray, w, h))))
              .getText();
          } catch {
            /* No complete code in this frame. */
          }
          if (result) {
            setOpen(false);
            callback.current(result);
            return;
          }
        }
        timer = window.setTimeout(tick, 180);
      };
      tick();
    };
    void start().catch(() => {
      if (!stopped) {
        toast.error('Camera unavailable. Type the code or use a USB scanner.');
        setOpen(false);
      }
    });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open]);
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" onClick={() => setOpen(!open)}>
        <Camera className="mr-2 h-4 w-4" />
        {open ? 'Stop camera' : 'Scan barcode or QR'}
      </Button>
      {open && (
        <video
          className="max-h-64 w-full rounded-lg bg-black"
          ref={video}
          playsInline
          muted
          aria-label="Scan a barcode"
        />
      )}
    </div>
  );
}
