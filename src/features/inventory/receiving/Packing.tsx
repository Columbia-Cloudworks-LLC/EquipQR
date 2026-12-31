import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { Field, grid, panel } from './Controls';
import { bucket, command } from './client';
import type { Lot, Work } from './model';

export function Packing({ w, l }: { w: Work; l: Lot }) {
  const [dimensions, setDimensions] = useState(l.data.dimensions ?? '');
  const [weight, setWeight] = useState(l.data.weight ?? '');
  const [file, setFile] = useState<File>();
  const save = async () => {
    let photo = '';
    if (file) {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)
        throw Error('Choose a JPEG, PNG or WebP image up to 5 MB.');
      photo = [w.org, w.job.id, w.user, crypto.randomUUID()].join('/');
      const { error } = await supabase.storage.from(bucket).upload(photo, file, { upsert: false });
      if (error) throw error;
    }
    await command(w.org, w.job.id, 'packet', { id: l.id, version: l.version, dimensions, weight, photo });
    await w.refresh();
  };
  return (
    <details className={panel}>
      <summary className="cursor-pointer font-semibold">Complete seller packet</summary>
      <p>
        Add package details without changing stock or the approved price. Select photos for sharing
        separately.
      </p>
      <div className={grid}>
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
      </div>
      <Button
        disabled={w.busy || !w.online || !dimensions.trim() || !weight.trim()}
        onClick={() => void w.run(save)}
      >
        Save package details
      </Button>
    </details>
  );
}
