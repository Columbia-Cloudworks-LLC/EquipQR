import React from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { NotesVisibilityFilterValue } from '@/components/common/noteCardPermissions';

interface NotesVisibilityFilterProps {
  value: NotesVisibilityFilterValue;
  onChange: (value: NotesVisibilityFilterValue) => void;
  className?: string;
  noMatches?: boolean;
}

const NotesVisibilityFilter: React.FC<NotesVisibilityFilterProps> = ({
  value,
  onChange,
  className,
  noMatches,
}) => (
  <div className={className}>
    <Select value={value} onValueChange={(v) => onChange(v as NotesVisibilityFilterValue)}>
      <SelectTrigger className="ml-auto h-9 w-48 max-w-full focus:ring-inset focus:ring-offset-0" aria-label="Filter notes by visibility">
        <Filter className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <SelectValue placeholder="All notes" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All notes</SelectItem>
        <SelectItem value="public">Shared only</SelectItem>
        <SelectItem value="private">My private notes</SelectItem>
      </SelectContent>
    </Select>
    {noMatches && value !== 'all' && (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 rounded-md border p-3">
        <p role="status" className="text-sm text-muted-foreground">
          {value === 'private' ? 'You haven’t added any private notes here.' : 'No shared notes yet.'}
        </p>
        <Button variant="link" className="min-h-11 px-0" onClick={() => onChange('all')}>
          Show all notes
        </Button>
      </div>
    )}
  </div>
);

export default NotesVisibilityFilter;
