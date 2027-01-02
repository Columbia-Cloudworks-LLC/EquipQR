import { strToU8, zipSync } from 'fflate';
import { arrayToCsv } from '@/utils/exportUtils';
import { allocation, listingIdentity, saleReadiness, type Lot } from './model';

// Marketplace content is deliberately allowlisted. Never include signed URLs,
// receiver notes, serials, purchase costs or internal approval details.
export const activeListing = (l: Lot): l is Lot & { approved_at: string } =>
  !!l.approved_at && !!allocation(l).sell && ['reserved', 'listed'].includes(l.sale_status);

export function listingCsv(l: Lot) {
  if (!activeListing(l)) throw Error('An active sale is required for a listing draft.');
  const { brand, mpn, reason } = listingIdentity(l);
  if (!brand || (!mpn && !reason)) throw Error('Review brand and MPN before exporting.');
  const d = l.decision ?? {};
  return arrayToCsv(
    [
      'Title',
      'Brand',
      'MPN',
      'Condition',
      'Defects',
      'Description',
      'Dimensions',
      'Weight',
      'Units',
      'Unit',
      'Lot price',
      'Channel',
    ],
    [
      [
        l.data.name,
        brand,
        mpn || 'Does not apply',
        l.data.condition,
        l.data.defects,
        d.publicNotes,
        l.data.dimensions,
        l.data.weight,
        String(allocation(l).sell),
        l.unit,
        d.price,
        d.channel,
      ].map((x) => x || ''),
    ]
  );
}

export function sellerArchive(l: Lot, photos: Uint8Array[]) {
  if (!activeListing(l)) throw Error('Approve an active sale allocation first.');
  const missing = saleReadiness(l, photos.length);
  if (missing.length) throw Error('Before exporting: ' + missing.join(', '));
  const d = l.decision ?? {};
  const files: Record<string, Uint8Array> = {
    'public/listing-draft.csv': strToU8(listingCsv(l)),
    'internal/do-not-publish.csv': strToU8(
      arrayToCsv(
        [
          'Tag',
          'Pickup bin',
          'Quantity',
          'Unit',
          'Minimum price',
          'Inspection',
          'Approval date',
          'Listing reference',
        ],
        [
          [
            l.tag,
            l.bin,
            String(allocation(l).sell),
            l.unit,
            d.floor || 'Unset',
            d.test || '',
            l.approved_at,
            l.listing || '',
          ],
        ]
      )
    ),
  };
  photos.forEach((bytes, i) => {
    files['public/photo-' + (i + 1) + '.jpg'] = bytes;
  });
  return zipSync(files, { level: 0 });
}

// A quality floor for this workflow. Dimensions alone cannot verify
// the markings or condition, so the reviewer must inspect the preview.
export const photoSizeMessage =
  'Choose a clear product photo at least 500 × 240 pixels in either orientation.';
export const usablePhoto = (width: number, height: number) =>
  Math.max(width, height) >= 500 && Math.min(width, height) >= 240;
export async function checkPhoto(blob: Blob) {
  const image = await createImageBitmap(blob);
  try {
    if (!usablePhoto(image.width, image.height)) throw Error(photoSizeMessage);
  } finally {
    image.close();
  }
}

// Only explicitly selected, re-encoded image pixels leave the private bucket.
// Strip embedded metadata including device location and original filenames.
export async function productPhoto(blob: Blob) {
  const image = await createImageBitmap(blob);
  try {
    if (!usablePhoto(image.width, image.height)) throw Error(photoSizeMessage);
    const scale = Math.min(1, 2048 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw Error('Cannot prepare photo.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const output = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(Error('Cannot prepare photo.'))),
        'image/jpeg',
        0.92
      )
    );
    return new Uint8Array(await output.arrayBuffer());
  } finally {
    image.close();
  }
}
