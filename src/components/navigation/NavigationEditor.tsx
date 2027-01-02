import { useState, type CSSProperties, type PointerEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowDown, ArrowUp, ChevronLeft, ChevronRight, GripVertical,
  LockKeyhole, Monitor, RotateCcw, ScanLine, Smartphone,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUnsavedChanges } from '@/components/settings/useSettingsDraft';
import { cn } from '@/lib/utils';
import { MobileTabs, NavigationLinks } from './NavigationLinks';
import { destinations, groups, serializeOrder, type Group, type Layout, type NavigationOrder } from './navigation';

const items = { ...destinations, ...groups };
type Item = keyof typeof items;

interface OrderListProps {
  list: keyof NavigationOrder;
  draft: NavigationOrder;
  update: (order: NavigationOrder) => void;
  enter: (group: Group) => void;
}

function OrderList({ list, draft, update, enter }: OrderListProps) {
  const [announcement, announce] = useState('');
  const [dragging, setDragging] = useState<Item>();
  const ids: Item[] = draft[list];

  function move(id: Item, target: number) {
    const index = ids.indexOf(id);
    if (index === target || target < 0 || target >= ids.length) return;
    const changed = [...ids];
    changed.splice(index, 1);
    changed.splice(target, 0, id);
    update({ ...draft, [list]: changed });
    announce(items[id].label + ' moved to position ' + (target + 1) + ' of ' + ids.length);
  }

  // Capture on the list, which stays mounted when React moves a row.
  function drag(event: PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    const rows = event.currentTarget.querySelectorAll<HTMLElement>('[data-movable]');
    const target = Array.from(rows).findIndex(row => {
      const { top, bottom } = row.getBoundingClientRect();
      return event.clientY >= top && event.clientY <= bottom;
    });
    move(dragging, target);
  }

  return (
    <div className="divide-y overflow-hidden rounded-xl border bg-card"
      onPointerMove={drag} onLostPointerCapture={() => setDragging(undefined)}
      onPointerDown={event => {
        const handle = event.target instanceof Element ? event.target.closest('[data-handle]') : null;
        if (!handle || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(ids[Number(handle.getAttribute('data-handle'))]);
      }}>
      <span className="sr-only" aria-live="polite">{announcement}</span>
      {ids.map((id, index) => {
        const { label, icon: Icon } = items[id];
        return (
          <div key={id}>
            {list === 'mobile' && index === 2 && (
              <div className="flex min-h-14 items-center gap-2.5 border-b bg-muted/40 px-3 text-sm font-medium">
                <LockKeyhole className="mr-1 text-muted-foreground" size={16} />
                <ScanLine size={18} className="text-primary" /> Scan
                <span className="ml-auto text-xs text-muted-foreground">Fixed in center</span>
              </div>
            )}
            <div data-movable className={cn('flex min-h-14 items-center gap-2 pr-1 text-sm font-medium', dragging === id && 'bg-primary/10')}>
              <span aria-hidden data-handle={index}
                className="grid min-h-14 w-9 shrink-0 touch-none select-none place-items-center text-muted-foreground cursor-grab active:cursor-grabbing">
                <GripVertical size={18} />
              </span>
              <Icon size={18} className="shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">{label}</span>
              {(id === 'forms' || id === 'fleet') && (
                <button type="button" className="flex min-h-11 shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                  aria-label={'Reorder links in ' + label} onClick={() => enter(id)}>
                  {draft[id].length} links <ChevronRight size={15} />
                </button>
              )}
              <div className="flex shrink-0">
                <Button variant="ghost" size="icon" className="size-11" aria-label={'Move ' + label + ' up'}
                  disabled={index === 0} onClick={() => move(id, index - 1)}><ArrowUp /></Button>
                <Button variant="ghost" size="icon" className="size-11" aria-label={'Move ' + label + ' down'}
                  disabled={index === ids.length - 1} onClick={() => move(id, index + 1)}><ArrowDown /></Button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface EditorProps {
  layout: Layout;
  defaults: NavigationOrder;
  initial: NavigationOrder;
  highlight: CSSProperties;
  persistent: boolean;
  cancel: () => void;
  save: (order: NavigationOrder) => void;
}

export default function NavigationEditor({ initial, defaults, layout, highlight, persistent, cancel, save }: EditorProps) {
  const [draft, update] = useState(initial);
  const [group, enter] = useState<Group>();
  const [leaving, setLeaving] = useState(false);
  const mobile = layout === 'mobile';
  const value = serializeOrder(draft, layout);
  const dirty = value !== serializeOrder(initial, layout);
  useUnsavedChanges(dirty);
  const leave = () => dirty ? setLeaving(true) : cancel();
  const shared = { draft, update, enter };
  const actions = <>
    <Button variant="ghost" onClick={leave}>Cancel</Button>
    <Button onClick={() => save(draft)} disabled={!dirty}>Save order</Button>
  </>;
  const restore = (
    <Button variant="ghost" className="min-h-11 px-1 text-muted-foreground" onClick={() => update(defaults)}
      disabled={value === serializeOrder(defaults, layout)}>
      <RotateCcw /> Restore default order
    </Button>
  );

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) leave(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-modal-backdrop bg-background" />
        <Dialog.Content className="device-editor fixed inset-0 z-modal flex h-dvh bg-background text-foreground" data-equipqr-dialog-content="true">
          {!mobile && (
            <aside className="hidden w-60 shrink-0 border-r md:block" inert>
              <NavigationLinks preview order={draft} highlight={highlight} focusGroup={group} />
            </aside>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            {mobile && <div className="flex shrink-0 items-center justify-between border-b px-3 py-2">{actions}</div>}
            <div className="flex-1 overflow-y-auto overscroll-contain">
              <div className="mx-auto max-w-2xl space-y-5 px-4 py-5 sm:px-7 sm:py-8">
                <div className="space-y-2">
                  {group && <button className="flex min-h-11 items-center gap-1 text-sm text-muted-foreground"
                    onClick={() => enter(undefined)}><ChevronLeft size={16} />Customize sidebar</button>}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Dialog.Title className="text-2xl font-semibold tracking-tight">
                      {mobile ? 'Customize navigation' : group ? groups[group].label : 'Customize sidebar'}
                    </Dialog.Title>
                    {!mobile && <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Monitor size={15} />This device only</span>}
                  </div>
                  <Dialog.Description className="text-sm text-muted-foreground">
                    Drag a row or use the arrows to reorder {mobile ? 'the bottom bar on this device.' : group ? 'links in this group.' : 'items within each section.'}
                    {!persistent && ' With optional storage off, changes last only for this visit.'}
                  </Dialog.Description>
                </div>
                {mobile ? <OrderList list="mobile" {...shared} /> : group ? (
                  <OrderList key={group} list={group} {...shared} />
                ) : (
                  <>
                    <section>
                      <h2 className="device-caption">Workspace</h2>
                      <OrderList list="workspace" {...shared} />
                    </section>
                    {draft.tools.length > 0 && <section>
                      <h2 className="device-caption">Tools</h2>
                      <OrderList list="tools" {...shared} />
                    </section>}
                  </>
                )}
                {mobile && restore}
              </div>
            </div>
            {mobile ? <>
              <div className="flex items-center justify-between border-t px-4 py-2 text-xs text-muted-foreground">
                <span>Live preview</span><span className="flex items-center gap-1.5"><Smartphone size={14} />This device only</span>
              </div>
              <div inert><MobileTabs order={draft} preview /></div>
            </> : (
              <div className="border-t">
                <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-7">
                  {restore}<div className="flex gap-2">{actions}</div>
                </div>
              </div>
            )}
          </div>
          <Dialog.Root open={leaving} onOpenChange={setLeaving}>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-modal bg-black/65" />
              <Dialog.Content className="fixed left-1/2 top-1/2 z-modal w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl border bg-card p-5">
                <Dialog.Title className="text-lg font-semibold">Save your changes?</Dialog.Title>
                <Dialog.Description className="text-sm text-muted-foreground">You have unsaved changes to the order on this device.</Dialog.Description>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="ghost" onClick={() => setLeaving(false)}>Keep editing</Button>
                  <Button variant="outline" onClick={cancel}>Discard</Button>
                  <Button onClick={() => save(draft)}>Save order</Button>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
