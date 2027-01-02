import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

export interface MultiSelectActionOption {
  id: string;
  label: string;
  sublabel?: string;
  /** Extra text matched by the search box in addition to label/sublabel. */
  searchText?: string;
  /**
   * When set, the row renders checked and disabled with this badge text —
   * used for records that already have the assignment/grant.
   */
  lockedNote?: string;
}

interface MultiSelectActionMenuProps {
  /** Popover trigger, rendered via Radix asChild (must accept a ref). */
  trigger: ReactElement;
  title: string;
  description?: string;
  options: MultiSelectActionOption[];
  isLoading?: boolean;
  /** Disables interaction and swaps the action label while the action runs. */
  isPending?: boolean;
  searchPlaceholder?: string;
  loadingText?: string;
  emptyText: string;
  noMatchText?: string;
  /** Action button label for the current selection count. */
  actionLabel: (selectedCount: number) => string;
  onAction: (selectedIds: string[]) => void | Promise<void>;
  align?: 'start' | 'end';
  /** Unique prefix for checkbox element ids when several menus share a page. */
  idPrefix: string;
}

/**
 * Shared search + select all/none/inverse + act-on-selection popover.
 * Powers daily check-in template assignment, PM template assignment, and
 * inventory parts access grants so every bulk picker behaves identically.
 */
export function MultiSelectActionMenu({
  trigger,
  title,
  description,
  options,
  isLoading = false,
  isPending = false,
  searchPlaceholder = 'Search...',
  loadingText = 'Loading…',
  emptyText,
  noMatchText = 'No matches for your search.',
  actionLabel,
  onAction,
  align = 'end',
  idPrefix,
}: MultiSelectActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selection, setSelectedIds] = useState<string[]>([]);
  const selectedIds = useMemo(() => {
    const available = new Set(options.filter(option => !option.lockedNote).map(option => option.id));
    return selection.filter(id => available.has(id));
  }, [options, selection]);

  const filteredOptions = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return options;
    return options.filter((option) => {
      const haystack = [option.label, option.sublabel ?? '', option.searchText ?? '']
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [options, search]);

  const selectableFilteredIds = useMemo(
    () => filteredOptions.filter((option) => !option.lockedNote).map((option) => option.id),
    [filteredOptions],
  );

  function toggleOption(optionId: string, checked: boolean) {
    setSelectedIds((current) =>
      checked ? [...current, optionId] : current.filter((id) => id !== optionId),
    );
  }

  function selectAll() {
    setSelectedIds((current) => [...new Set([...current, ...selectableFilteredIds])]);
  }

  function selectNone() {
    setSelectedIds([]);
  }

  function selectInverse() {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const id of selectableFilteredIds) {
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
      }
      return [...next];
    });
  }

  async function handleAction() {
    if (selectedIds.length === 0) return;
    try {
      await onAction(selectedIds);
    } catch {
      // Callers surface failures (mutation hooks toast). Keep the popover
      // open with the selection intact so the user can retry.
      return;
    }
    setSelectedIds([]);
    setSearch('');
    setOpen(false);
  }

  return (
    // Non-modal: menus open inside Sheets/Dialogs (e.g. Parts Access). Radix
    // Popover ≥1.1.19 focus-traps by default and blocks nested open otherwise.
    <Popover open={open} onOpenChange={next => {
      if (!next && isPending) return;
      if (!next) { setSelectedIds([]); setSearch(''); }
      setOpen(next);
    }} modal={false}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align={align}
        collisionPadding={8}
        className="flex max-h-[var(--radix-popover-content-available-height)] w-[28rem] max-w-[calc(100vw-1rem)] flex-col overflow-y-auto overscroll-contain p-0"
      >
        <div className="shrink-0 space-y-2 p-3 sm:space-y-3 sm:p-4">
          <div className="space-y-1">
            <p className="text-sm font-medium">{title}</p>
            {description && <p className="text-xs text-muted-foreground">{description}</p>}
          </div>
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
          />
          {!isLoading && filteredOptions.length > 0 && (
            <div className="flex flex-wrap gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 px-2 text-xs"
                disabled={isPending || selectableFilteredIds.length === 0}
                onClick={selectAll}
              >
                Select all
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 px-2 text-xs"
                disabled={isPending || selectedIds.length === 0}
                onClick={selectNone}
              >
                Select none
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 px-2 text-xs"
                disabled={isPending || selectableFilteredIds.length === 0}
                onClick={selectInverse}
              >
                Invert selection
              </Button>
            </div>
          )}
        </div>

        <div className="min-h-20 max-h-[min(45dvh,24rem)] overflow-y-auto overscroll-contain border-y px-4 py-2">
          {isLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{loadingText}</p>
          ) : options.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>
          ) : filteredOptions.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{noMatchText}</p>
          ) : (
            <ul className="space-y-2">
              {filteredOptions.map((option) => {
                const isLocked = Boolean(option.lockedNote);
                const checkboxId = `${idPrefix}-${option.id}`;
                return (
                  <li key={option.id} className="flex items-start gap-3 rounded-md border p-3">
                    <Checkbox
                      id={checkboxId}
                      checked={isLocked || selectedIds.includes(option.id)}
                      disabled={isLocked || isPending}
                      onCheckedChange={(checked) => toggleOption(option.id, checked === true)}
                    />
                    <Label
                      htmlFor={checkboxId}
                      className="min-w-0 flex-1 cursor-pointer space-y-1"
                    >
                      <span className="block font-medium leading-tight">{option.label}</span>
                      {option.sublabel && (
                        <span className="block break-words text-xs text-muted-foreground">
                          {option.sublabel}
                        </span>
                      )}
                      {isLocked && (
                        <Badge variant="secondary" className="mt-1 font-normal">
                          {option.lockedNote}
                        </Badge>
                      )}
                    </Label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 bg-popover p-3 sm:p-4">
          <p role="status" className="mr-auto text-xs text-muted-foreground max-sm:w-full">
            {filteredOptions.length} {filteredOptions.length === 1 ? 'match' : 'matches'} · <span>{selectedIds.length} selected</span>
          </p>
          <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => {
            setSelectedIds([]);
            setSearch('');
            setOpen(false);
          }}>Cancel</Button>
          <Button
            type="button"
            size="sm"
            disabled={isPending || selectedIds.length === 0}
            onClick={() => void handleAction()}
          >
            {actionLabel(selectedIds.length)}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
