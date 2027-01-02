import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import QrScanner from 'qr-scanner';
import { AlertCircle, Camera, RotateCcw, Upload, Zap, ZapOff } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { parseEquipQRTarget } from '@/utils/qr';
import { getCameraAccessErrorMessage } from '@/features/equipment/utils/cameraAccessErrors';
import { useScanFeedback } from '@/hooks/useScanFeedback';

const BACK_CAMERA_LABEL_PATTERN = /\b(back|rear|environment|world|wide|telephoto)\b/i;

type Phase =
  | 'ready'
  | 'checking'
  | 'starting'
  | 'scanning'
  | 'decoded'
  | 'error'
  | 'no-camera';

type DecodeSource = 'camera' | 'upload';

function getPreferredListedCameraId(cameras: QrScanner.Camera[]): string {
  return cameras.find((camera) => BACK_CAMERA_LABEL_PATTERN.test(camera.label))?.id ?? cameras[0]?.id ?? '';
}

const EquipmentScanner: React.FC = () => {
  useDocumentTitle('Scan QR');
  const navigate = useNavigate();
  const { prepareFeedback, markPendingFeedback } = useScanFeedback();
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scannerRef = useRef<QrScanner | null>(null);
  const handledDecodeRef = useRef(false);

  const [phase, setPhase] = useState<Phase>('ready');
  const [scanSource, setScanSource] = useState<DecodeSource>('camera');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const uploadRef = useRef<File | null>(null);
  /** Increment to begin or restart the live camera session (0 = user has not opted in). */
  const [cameraRunId, setCameraRunId] = useState(0);
  const [cameras, setCameras] = useState<QrScanner.Camera[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [hasFlash, setHasFlash] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [isImageScanning, setIsImageScanning] = useState(false);
  const [liveMessage, setLiveMessage] = useState('');

  const stopScannerSafe = useCallback(() => {
    try {
      scannerRef.current?.stop();
    } catch {
      /* ignore */
    }
  }, []);

  const destroyScannerSafe = useCallback(() => {
    try {
      scannerRef.current?.destroy();
    } catch {
      /* ignore */
    }
    scannerRef.current = null;
  }, []);

  const handleDecodedPayload = useCallback(
    (raw: string, source: DecodeSource) => {
      if (handledDecodeRef.current) return;
      const parsed = parseEquipQRTarget(raw);
      if (!parsed.ok) {
        handledDecodeRef.current = true;
        stopScannerSafe();
        setPhase('error');
        setErrorMessage(parsed.message);
        setLiveMessage(parsed.message);
        return;
      }
      handledDecodeRef.current = true;
      stopScannerSafe();
      setPhase('decoded');
      setLiveMessage('QR code recognized. Opening link.');
      if (source === 'camera') {
        markPendingFeedback();
      }
      const photoLookup = source === 'upload' && parsed.kind === 'equipment';
      navigate(photoLookup ? parsed.path + (parsed.path.includes('?') ? '&' : '?') + 'source=upload' : parsed.path);
    },
    [navigate, stopScannerSafe, markPendingFeedback]
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;

    if (cameraRunId === 0) {
      if (!uploadRef.current) setPhase('ready');
      return () => {
        cancelled = true;
      };
    }

    handledDecodeRef.current = false;
    destroyScannerSafe();
    setErrorMessage(null);
    setCameras([]);
    setSelectedCameraId('');
    setHasFlash(false);
    setFlashOn(false);

    const run = async () => {
      setPhase('checking');
      try {
        const hasCam = await QrScanner.hasCamera();
        if (cancelled) return;
        if (!hasCam) {
          setPhase('no-camera');
          return;
        }

        setPhase('starting');
        const scanner = new QrScanner(
          video,
          (result) => {
            if (!cancelled && scannerRef.current === scanner) handleDecodedPayload(result.data, 'camera');
          },
          {
            onDecodeError: () => {
              /* expected noise between frames */
            },
            preferredCamera: 'environment',
            highlightScanRegion: true,
            highlightCodeOutline: true,
            returnDetailedScanResult: true,
          }
        );
        scannerRef.current = scanner;

        await scanner.start();
        if (cancelled || scannerRef.current !== scanner) {
          scanner.destroy();
          return;
        }

        setPhase('scanning');

        const listed = await QrScanner.listCameras(true);
        if (!cancelled && listed.length > 0) {
          setCameras(listed);
          setSelectedCameraId(getPreferredListedCameraId(listed));
        }

        const hf = await scanner.hasFlash();
        if (!cancelled) setHasFlash(hf);
      } catch (e) {
        if (!cancelled && !uploadRef.current) {
          destroyScannerSafe();
          setPhase('error');
          setErrorMessage(getCameraAccessErrorMessage(e));
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      destroyScannerSafe();
    };
  }, [cameraRunId, destroyScannerSafe, handleDecodedPayload]);

  useEffect(() => () => { uploadRef.current = null; }, []);

  const handleCameraChange = async (cameraId: string) => {
    const scanner = scannerRef.current;
    if (!scanner || phase !== 'scanning') return;

    setSelectedCameraId(cameraId);
    setFlashOn(false);
    try {
      await scanner.setCamera(cameraId);
      if (scannerRef.current !== scanner || handledDecodeRef.current) return;
      const hf = await scanner.hasFlash();
      if (scannerRef.current === scanner) setHasFlash(hf);
    } catch (e) {
      if (scannerRef.current !== scanner || handledDecodeRef.current) return;
      destroyScannerSafe();
      setHasFlash(false);
      setPhase('error');
      setErrorMessage(getCameraAccessErrorMessage(e));
    }
  };

  const handleTorchToggle = async () => {
    const scanner = scannerRef.current;
    if (!scanner || !hasFlash) return;
    try {
      await scanner.toggleFlash();
      setFlashOn(scanner.isFlashOn());
    } catch {
      /* ignore unsupported torch */
    }
  };

  const handleImageSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setScanSource('upload');
    uploadRef.current = file;
    destroyScannerSafe();
    setCameraRunId(0);
    setPhase('ready');
    handledDecodeRef.current = false;
    setIsImageScanning(true);
    setErrorMessage(null);
    try {
      const result = await QrScanner.scanImage(file, { returnDetailedScanResult: true });
      if (uploadRef.current === file) handleDecodedPayload(result.data, 'upload');
    } catch {
      if (uploadRef.current !== file) return;
      setPhase('error');
      setErrorMessage('No QR code found in this image. Try another photo or use the camera.');
    } finally {
      if (uploadRef.current === file) setIsImageScanning(false);
    }
  };

  const handleStartCameraScan = () => {
    setScanSource('camera');
    uploadRef.current = null;
    setErrorMessage(null);
    prepareFeedback();
    setCameraRunId((n) => n + 1);
  };

  const showCameraPreview =
    phase === 'checking' || phase === 'starting' || phase === 'scanning';

  const placeholderMessage = (() => {
    if (isImageScanning) return 'Reading image…';
    if (phase === 'ready') {
      return 'Tap Start camera scan below. Your browser may ask for camera permission.';
    }
    if (phase === 'checking' || phase === 'starting') {
      return 'Starting camera…';
    }
    return null;
  })();

  return (
    <div className="mx-auto w-full max-w-lg space-y-4 p-4 pb-24 md:pb-6">
      <Card>
        <CardHeader className="space-y-1">
          <h1 data-route-heading="true" tabIndex={-1} className="text-xl font-semibold tracking-tight">Scan QR</h1>
          <p className="text-sm text-muted-foreground">
            Point the camera at an EquipQR sticker, or upload a photo of the code.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {liveMessage}
          </div>
          {(phase === 'error' || (phase === 'no-camera' && errorMessage)) && errorMessage && (
            <Alert variant="destructive" role="alert">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <span>{errorMessage}</span>
                <Button type="button" variant="outline" size="sm" onClick={scanSource === 'upload' ? () => fileInputRef.current?.click() : handleStartCameraScan} className="shrink-0">
                  <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
                  {scanSource === 'upload' ? 'Choose another photo' : 'Retry scan'}
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {phase !== 'decoded' && (
            <form className="space-y-2" onSubmit={event => {
              event.preventDefault();
              const term = new FormData(event.currentTarget).get('unit')?.toString().trim();
              if (term) navigate('/dashboard/equipment?' + new URLSearchParams({ search: term }));
            }}>
              <Label htmlFor="scanner-unit">No EquipQR tag? Search by unit, asset ID or serial number.</Label>
              <div className="flex gap-2">
                <Input id="scanner-unit" className="min-w-0 flex-1"
                  name="unit" placeholder="EX-014" maxLength={80} required pattern=".*\S.*" />
                <Button variant="outline" type="submit">Search equipment</Button>
              </div>
            </form>
          )}

          {phase === 'no-camera' && !errorMessage && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                No camera was detected. Use upload below or open this page on a device with a camera.
              </AlertDescription>
            </Alert>
          )}

          {phase === 'decoded' && (
            <Alert>
              <AlertDescription data-testid="scanner-decoded-state">Opening scanned link…</AlertDescription>
            </Alert>
          )}

          <div
            hidden={!showCameraPreview && !placeholderMessage}
            className="relative overflow-hidden rounded-lg border bg-black aspect-[4/3]"
            data-testid="scanner-video-container"
          >
            <video
              ref={videoRef}
              className={`h-full w-full object-cover ${showCameraPreview ? 'block' : 'hidden'}`}
              muted
              playsInline
              aria-label="Camera preview for QR scanning"
            />
            {!showCameraPreview && phase !== 'decoded' && (
              <div className="flex h-full items-center justify-center px-4 text-center text-sm text-white">
                {placeholderMessage}
              </div>
            )}
          </div>

          {phase === 'scanning' && cameras.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="scanner-camera-select">Camera</Label>
              <Select value={selectedCameraId} onValueChange={(cameraId) => void handleCameraChange(cameraId)}>
                <SelectTrigger id="scanner-camera-select">
                  <SelectValue placeholder="Choose a camera" />
                </SelectTrigger>
                <SelectContent>
                  {cameras.map((cam) => (
                    <SelectItem key={cam.id} value={cam.id}>
                      {cam.label || cam.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex flex-wrap gap-2 [&>button]:min-h-[44px]">
            {phase === 'ready' && !isImageScanning && (
              <Button
                type="button"
                variant="default"
                size="sm"
                data-testid="scanner-start-camera"
                onClick={handleStartCameraScan}
              >
                <Camera className="mr-2 h-4 w-4" aria-hidden />
                Start camera scan
              </Button>
            )}

            {phase === 'scanning' && hasFlash && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleTorchToggle()}
                aria-pressed={flashOn}
                aria-label={flashOn ? 'Turn flash off' : 'Turn flash on'}
              >
                {flashOn ? (
                  <>
                    <ZapOff className="mr-2 h-4 w-4" aria-hidden />
                    Flash off
                  </>
                ) : (
                  <>
                    <Zap className="mr-2 h-4 w-4" aria-hidden />
                    Flash on
                  </>
                )}
              </Button>
            )}

            <Button
              type="button"
              variant={phase === 'no-camera' || phase === 'error' ? 'default' : 'outline'}
              size="sm"
              disabled={isImageScanning}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="mr-2 h-4 w-4" aria-hidden />
              {isImageScanning ? 'Reading image…' : 'Upload QR image'}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => void handleImageSelected(e)}
              disabled={isImageScanning}
              aria-label="Upload an image containing a QR code"
            />

            {((phase === 'error' && scanSource === 'upload') || (phase === 'no-camera' && !errorMessage)) && (
              <Button type="button" variant="outline" size="sm" onClick={handleStartCameraScan}>
                <Camera className="mr-2 h-4 w-4" aria-hidden />
                {scanSource === 'upload' ? 'Use camera' : 'Retry camera'}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default EquipmentScanner;
