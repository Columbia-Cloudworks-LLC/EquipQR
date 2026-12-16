import { Calendar, List, Rows3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PersistedViewMode } from '@/features/work-orders/calendar/url';
import { cn } from '@/lib/utils';

export type WorkOrdersViewToggleProps = {
  surface: PersistedViewMode;
  onChange: (surface: PersistedViewMode) => void;
  className?: string;
  isMobile?: boolean;
  showCards?: boolean;
  onShowCardsChange?: (value: boolean) => void;
};

export function WorkOrdersViewToggle({
  surface,
  onChange,
  className,
  isMobile = false,
  showCards = false,
  onShowCardsChange,
}: WorkOrdersViewToggleProps) {
  return (
    <div
      className={cn('flex w-fit items-center rounded-md border', className)}
      role="radiogroup"
      aria-label="Work orders view"
    >
      <Button
        variant="ghost"
        size="default"
        className={cn('h-11 gap-2 rounded-r-none px-3 md:h-8', surface === 'list' && !showCards && 'bg-muted')}
        onClick={() => {
          onShowCardsChange?.(false);
          onChange('list');
        }}
        aria-label="List view"
        aria-checked={surface === 'list' && !showCards}
        role="radio"
      >
        <List className="h-3.5 w-3.5" />
        <span>List</span>
      </Button>
      {!isMobile && onShowCardsChange && (
        <Button
          variant="ghost"
          className={cn('gap-2 rounded-none px-3', surface === 'list' && showCards && 'bg-muted')}
          onClick={() => {
            onShowCardsChange(true);
            onChange('list');
          }}
          aria-label="Cards view"
          aria-checked={surface === 'list' && showCards}
          role="radio"
        >
          <Rows3 aria-hidden />
          Cards
        </Button>
      )}
      <Button
        variant="ghost"
        size="default"
        className={cn('h-11 gap-2 rounded-l-none px-3 md:h-8', surface === 'calendar' && 'bg-muted')}
        onClick={() => onChange('calendar')}
        aria-label={isMobile ? 'Agenda view' : 'Calendar view'}
        aria-checked={surface === 'calendar'}
        role="radio"
      >
        <Calendar className="h-3.5 w-3.5" />
        <span>{isMobile ? 'Agenda' : 'Calendar'}</span>
      </Button>
    </div>
  );
}
