import { useState } from 'react';
import { Check } from 'lucide-react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { resolveSidebarColor, sidebarColors, sidebarInk } from '@/lib/sidebarColor';

export default function SidebarSwatches() {
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const [saving, setSaving] = useState<string>();
  const [failed, setFailed] = useState(false);
  const saved = sidebarColors.find(color => color.id === user?.user_metadata?.sidebar_color);
  const selected = saving ?? saved?.id ?? 'default';
  const fallback = resolveSidebarColor(null, currentOrganization?.backgroundColor);
  const options = [{ id: 'default', name: 'Default', hex: fallback }, ...sidebarColors];

  async function save(id: string) {
    if (saving) return;
    setFailed(false);
    setSaving(id);
    try {
      // AuthProvider receives the updated user and refreshes the sidebar.
      const { error } = await supabase.auth.updateUser({
        data: { sidebar_color: id === 'default' ? null : id },
      });
      if (error) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(undefined);
    }
  }

  return (
    <fieldset className="min-w-0 space-y-3 sm:col-span-2" disabled={!user} aria-busy={!!saving}>
      <legend className="text-sm font-medium">Sidebar color</legend>
      <p className="text-sm text-muted-foreground">
        Choose your header and active menu color across organizations. Default uses
        the organization color or Equipment Yellow.
      </p>
      <div className="grid max-w-sm grid-cols-3 gap-2">
        {options.map(({ id, name, hex }) => (
          <label key={id} className="relative cursor-pointer">
            <input className="peer sr-only" type="radio" name="sidebar-color" value={id}
              checked={selected === id} onChange={() => void save(id)} />
            <span className="flex h-full flex-col items-center gap-2 rounded-lg border p-2 text-center text-xs peer-checked:border-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background">
              <span className="grid h-8 w-full place-items-center rounded-md border border-white/20"
                style={{ backgroundColor: hex, color: sidebarInk(hex) }}>
                {selected === id && <Check className="size-5" aria-hidden="true" strokeWidth={3} />}
              </span>
              {name}
            </span>
          </label>
        ))}
      </div>
      {saving && <p role="status" className="text-sm text-muted-foreground">Saving color…</p>}
      {failed && <p role="alert" className="text-sm text-destructive">Could not save your sidebar color. Please try again.</p>}
    </fieldset>
  );
}
