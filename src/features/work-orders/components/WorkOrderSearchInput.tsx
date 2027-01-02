import { useRef } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type WorkOrderSearchInputProps = {
  mobile?: boolean;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  updating?: boolean;
};

export function WorkOrderSearchInput({ mobile, value, onChange, onSubmit, updating }: WorkOrderSearchInputProps) {
  const searchInput = useRef<HTMLInputElement>(null);
  const Icon = updating ? Loader2 : Search;
  return (
    <>
      <Icon
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground',
          mobile ? 'left-3 h-4 w-4' : 'left-2.5 h-3.5 w-3.5',
          updating && 'motion-safe:animate-spin',
        )}
      />
      <Input
        ref={searchInput}
        id={mobile ? 'work-order-search-mobile' : undefined}
        placeholder="Search work orders..."
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) {
            onSubmit?.();
          }
        }}
        enterKeyHint="search"
        className={mobile ? 'h-11 pl-9 pr-11' : 'h-8 pl-8 pr-10 text-sm bg-transparent'}
        aria-label="Search work orders"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          className={cn(
            'absolute right-0 top-1/2 flex -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground',
            mobile ? 'size-11' : 'size-9',
          )}
          onClick={() => {
            onChange('');
            searchInput.current?.focus();
          }}
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
      <span className="sr-only" role="status">{updating ? 'Updating work orders…' : ''}</span>
    </>
  );
}
