import { useUnsavedChanges } from '@/components/settings/useSettingsDraft';
import { ShopReadiness } from './Readiness';
import { ShopRecords } from './ShopRecords';
import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { configure } from './api';
import type { Desk, Grant, Settings, UnitRule } from './contract';

type Props = { solo?: boolean; user?: string; org: string; desk: Desk; onSaved: () => void };
const selectStyle = 'w-full min-w-0 rounded-md border bg-background px-2 py-2 text-sm';
const money = (n?: number) => (n === undefined ? '' : (n / 100).toFixed(2));

function Rate({
  label,
  value,
  change,
  required,
}: {
  label: string;
  value?: number;
  change: (value?: number) => void;
  required?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="block text-sm font-medium">
      {label}
      <Input
        id={id}
        type="number"
        step="0.01"
        min="0"
        max="9999999"
        placeholder="Not set"
        required={required}
        defaultValue={money(value)}
        onChange={(e) => change(e.target.value === '' ? undefined : Math.round(e.target.valueAsNumber * 100))}
      />
    </label>
  );
}

function TeamScope({
  member,
  desk,
  grant,
  change,
}: {
  member: string;
  desk: Desk;
  grant: Grant;
  change: (grant?: Grant) => void;
}) {
  return (
    <fieldset className="space-y-2 rounded-md border p-3 text-sm">
      <legend className="px-1 font-semibold">{member}</legend>
      <p className="text-xs text-muted-foreground">
        Choose teams where this employee may process finished work.
      </p>
      <div className="grid max-h-48 gap-2 overflow-auto sm:grid-cols-2">
        {desk.teams.map((team) => (
          <label key={team.id} className="flex gap-2">
            <input
              type="checkbox"
              checked={grant.teamIds.includes(team.id)}
              onChange={(e) =>
                change({
                  ...grant,
                  teamIds: e.target.checked
                    ? [...grant.teamIds, team.id]
                    : grant.teamIds.filter((t) => t !== team.id),
                })
              }
            />
            {team.name} · {team.payer || 'Payer unlinked'}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-3 border-t pt-2">
        {(
          [
            ['createEquipment', 'Add equipment'],
            ['issueStock', 'Record stock use'],
            ['invoice', 'Create unsent invoices'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={grant[key]}
              onChange={(e) => change({ ...grant, [key]: e.target.checked })}
            />
            {label}
          </label>
        ))}
        <Button type="button" size="sm" variant="ghost" onClick={() => change()}>
          Remove access
        </Button>
      </div>
    </fieldset>
  );
}

function UnitEditor({
  value,
  desk,
  change,
}: {
  value: UnitRule;
  desk: Desk;
  change: (value?: UnitRule) => void;
}) {
  const id = useId();
  return (
    <div className="grid items-end gap-2 rounded-md border p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
      <label className="sm:col-span-2 lg:col-span-4">
        Stock item
        <select
          required
          value={value.itemId}
          className={selectStyle}
          onChange={(e) => change({ ...value, itemId: e.target.value })}
        >
          <option value="">Choose an item</option>
          {desk.items.map((item) => (
            <option key={item.id} value={item.id}>
              {[item.sku, item.name, item.location].filter(Boolean).join(' · ')} ({item.available} on hand)
            </option>
          ))}
        </select>
      </label>
      <label className="sm:col-span-2 lg:col-span-4">
        Names on paper (one per line)
        <textarea
          rows={2}
          className={selectStyle}
          defaultValue={(value.aliases || []).join('\n')}
          placeholder="Approved shop shorthand for this item and location"
          onChange={(e) =>
            change({
              ...value,
              aliases: e.target.value
                .split('\n')
                .map((v) => v.trim())
                .filter(Boolean),
            })
          }
        />
      </label>
      <label htmlFor={id + '-0'}>
        Unit on paper
        <Input
          id={id + '-0'}
          required
          maxLength={30}
          placeholder="gal"
          value={value.unit}
          onChange={(e) => change({ ...value, unit: e.target.value })}
        />
      </label>
      <label htmlFor={id + '-1'}>
        Counted in
        <Input
          id={id + '-1'}
          required
          maxLength={30}
          placeholder="qt"
          value={value.countUnit}
          onChange={(e) => change({ ...value, countUnit: e.target.value })}
        />
      </label>
      <label htmlFor={id + '-2'}>
        Counts per paper unit
        <Input
          id={id + '-2'}
          type="number"
          required
          min="0.000001"
          step="any"
          defaultValue={value.factor}
          onChange={(e) => change({ ...value, factor: e.target.valueAsNumber })}
        />
      </label>
      <Rate
        label="Sale price per paper unit ($)"
        required
        value={value.priceCents}
        change={(price) => change({ ...value, priceCents: price ?? 0 })}
      />
      <p className="text-xs text-muted-foreground sm:col-span-1 lg:col-span-3">
        {value.unit && value.countUnit && value.factor > 0
          ? '1 ' + value.unit + ' uses ' + value.factor + ' ' + value.countUnit + ' of existing stock.'
          : 'Confirm the physical count unit before saving.'}
      </p>
      <Button type="button" size="sm" variant="ghost" onClick={() => change()}>
        <Trash2 aria-hidden /> Remove rule
      </Button>
    </div>
  );
}

export function Setup({ org, desk, onSaved, solo, user }: Props) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Settings>(desk.settings);
  const [keys, setKeys] = useState(() => draft.units.map(() => crypto.randomUUID()));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useUnsavedChanges(desk.admin && !saved && JSON.stringify(draft) !== JSON.stringify(desk.settings));
  if (!desk.admin) return null;
  const update = (next: Partial<Settings>) => {
    setSaved(false);
    setDraft((prev) => ({ ...prev, ...next }));
  };
  const submit = async () => {
    if (pending) return;
    setError('');
    setPending(true);
    try {
      if (draft.grants.some((g) => !g.teamIds.length))
        throw new Error('Select a team for every employee or remove their access.');
      if (draft.enabled && !draft.reviewer.trim())
        throw new Error('Choose who handles incomplete paperwork.');
      const stored = await configure(org, draft);
      setDraft(stored);
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: ['finished-paperwork-access', org] });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Settings could not be saved.');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-4">
      {solo && (
        <p className="text-sm">
          You can enter, review and finish paperwork yourself. Choose “Internal or warranty” for work with no customer charge.
          Connect QuickBooks when you want to invoice a customer.
        </p>
      )}
      <ShopReadiness desk={desk} org={org} draft={draft} solo={solo} />
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset className="min-w-0 space-y-4" disabled={pending}>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => update({ enabled: e.target.checked })}
            />
            Enable finished paperwork for this shop
          </label>
          <label htmlFor="paperwork-reviewer" className="block text-sm">
            {solo ? 'Your label for paperwork to review later' : 'Who reviews exceptions?'}
            <Input
              id="paperwork-reviewer"
              placeholder="Person or queue"
              maxLength={100}
              value={draft.reviewer}
              required={draft.enabled}
              onChange={(e) => update({ reviewer: e.target.value })}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <Rate
              label="Labor ($/hour)"
              value={draft.laborCents}
              change={(laborCents) => update({ laborCents })}
            />
            <Rate
              label="Travel ($/hour)"
              value={draft.travelCents}
              change={(travelCents) => update({ travelCents })}
            />
            <Rate
              label="Mileage ($/mile)"
              value={draft.mileageCents}
              change={(mileageCents) => update({ mileageCents })}
            />
          </div>
          <ShopRecords desk={desk} draft={draft} update={update} />
          <details open={!solo} className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
            <summary className="cursor-pointer font-semibold">Before sending your first QuickBooks invoice</summary>
            <p>
              Open Account and settings → Sales → Invoice payments in QuickBooks. Check automatic sending
              and “Your customer pays the fee”. Turn both off for unsent invoices without a customer ACH fee.
              QuickBooks can offer this fee even when cards and bank payments are off on the invoice.
            </p>
            <p>
              Preview a long invoice. In PDF view, check the shop name, address, contact email, service note
              and last page. In Payor view, compare the amount due with the printed total before delivery.
            </p>
          </details>
          {(!solo || draft.grants.length > 0) && <>
            <h3 className="font-semibold">Employee access</h3>
            <p className="text-sm text-muted-foreground">
              Connect QuickBooks and map each team to its customer in advance. Employees can use the approved
              account without managing the connection.
            </p>
            {draft.grants.map((grant) => (
              <TeamScope
                key={grant.userId}
                grant={grant}
                desk={desk}
                member={desk.members.find((m) => m.id === grant.userId)?.name || 'Unavailable employee'}
                change={(next) =>
                  update({
                    grants: draft.grants.flatMap((g) => (g.userId !== grant.userId ? [g] : next ? [next] : [])),
                  })
                }
              />
            ))}
            <select
              className={selectStyle}
              value=""
              aria-label="Add employee"
              onChange={(e) => {
                if (e.target.value)
                  update({
                    grants: [
                      ...draft.grants,
                      {
                        userId: e.target.value,
                        teamIds: [],
                        createEquipment: false,
                        issueStock: false,
                        invoice: false,
                      },
                    ],
                  });
              }}
            >
              <option value="">Add an employee…</option>
              {desk.members
                .filter((m) => m.id !== user && !draft.grants.some((g) => g.userId === m.id))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
          </>}
          <h3 className="font-semibold">Prices and stock units</h3>
          <p className="text-sm text-muted-foreground">
            Use the unit already counted in inventory. These rules never convert the existing balance. For oil
            already counted in quarts, 1 US gallon uses 4 quarts. Choose a whole count for every issue.
          </p>
          {draft.units.map((rule, i) => (
            <UnitEditor
              key={keys[i]}
              value={rule}
              desk={desk}
              change={(next) => {
                if (!next) setKeys((prev) => prev.filter((_, index) => index !== i));
                update({
                  units: draft.units.flatMap((u, index) => (index !== i ? [u] : next ? [next] : [])),
                });
              }}
            />
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setKeys((prev) => [...prev, crypto.randomUUID()]);
              update({
                units: [...draft.units, { itemId: '', unit: '', countUnit: '', factor: 1, priceCents: 0 }],
              });
            }}
          >
            <Plus aria-hidden /> Add stock rule
          </Button>
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Save shop settings'}
          </Button>
          {saved && (
            <p role="status" className="text-sm">
              Settings saved
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
