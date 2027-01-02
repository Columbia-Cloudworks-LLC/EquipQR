import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { Check, Field, grid, panel } from './Controls';
import { bucket, command } from './client';
import { checkPhoto } from './seller';
import type { Lot, Work } from './model';

export function Packing({ w, l, selected }: { w: Work; l: Lot; selected?: string }) {
  const listed = l.sale_status === 'listed';
  const [dimensions, setDimensions] = useState(l.data.dimensions ?? '');
  const [weight, setWeight] = useState(l.data.weight ?? '');
  const [brand, setBrand] = useState(l.decision?.listingBrand ?? l.data.manufacturer ?? '');
  const [unbranded, setUnbranded] = useState(l.decision?.unbranded === 'true');
  const [mpn, setMpn] = useState(l.decision?.listingMpn ?? l.data.mpn ?? '');
  const [reason, setReason] = useState(l.decision?.noMpnReason ?? '');
  const [file, setFile] = useState<File>();
  const save = async () => {
    let photo = '';
    if (!listed && file) {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)
        throw Error('Choose a JPEG, PNG or WebP image up to 5 MB.');
      await checkPhoto(file);
      photo = [w.org, w.job.id, w.user, crypto.randomUUID()].join('/');
      const { error } = await supabase.storage.from(bucket).upload(photo, file, { upsert: false });
      if (error) throw error;
    }
    await command(w.org, w.job.id, 'packet', {
      id: l.id,
      version: l.version,
      ...(listed ? {} : { dimensions, weight, photo, checkedPhoto: photo || selected || '' }),
      listingBrand: brand.trim(),
      unbranded: String(unbranded),
      listingMpn: mpn.trim(),
      noMpnReason: mpn.trim() ? '' : reason.trim(),
    });
    await w.refresh();
  };
  return (
    <details className={panel}>
      <summary className="cursor-pointer font-semibold">
        {listed ? 'Review listing identity' : 'Complete seller packet'}
      </summary>
      <p>
        {listed
          ? 'Update the buyer-facing brand and MPN. The listing reference, package and stock stay unchanged.'
          : 'Add package details without changing stock or the approved price. Select photos for sharing separately.'}
      </p>
      <div className={grid}>
        <Field label="Listing brand" value={brand} onChange={setBrand} disabled={unbranded} />
        <Check
          label="I confirmed this part is unbranded"
          checked={unbranded}
          onChange={() => setUnbranded(!unbranded)}
        />
        <Field label="Manufacturer part number for listing" value={mpn} onChange={setMpn} />
        {!mpn.trim() && <Field label="Why no MPN applies (internal)" value={reason} onChange={setReason} />}
        {!listed && (
          <>
            <Field label="Packed dimensions with units" value={dimensions} onChange={setDimensions} />
            <Field label="Packed weight with units" value={weight} onChange={setWeight} />
            <label>
              Product photo
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setFile(e.target.files?.[0])}
              />
            </label>
          </>
        )}
      </div>
      <Button
        disabled={
          w.busy ||
          !w.online ||
          (listed
            ? (!unbranded && !brand.trim()) || (!mpn.trim() && !reason.trim())
            : !dimensions.trim() || !weight.trim())
        }
        onClick={() => void w.run(save)}
      >
        {listed ? 'Save listing identity' : 'Save package details'}
      </Button>
    </details>
  );
}
