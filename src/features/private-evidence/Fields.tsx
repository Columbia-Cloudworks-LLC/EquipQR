import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { choices, keys, live, fileTypes } from './api';
import { documentKinds, transportKinds, subjects, subjectSchema, type Context, type Choice, type Subject } from './model';

export const control = 'block h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm';
export const label = 'block min-w-0 space-y-1.5 text-sm font-medium';
export const pair = 'grid min-w-0 gap-3 sm:grid-cols-2';
export const panel = 'min-w-0 space-y-4 rounded-xl border bg-card p-4 sm:p-5';

export function Reviewer({ people, initial, due }: { people: Choice[]; initial?: string; due?: string | null }) {
  return (
    <div className={pair}>
      <label className={label}><span>Responsible person</span>
        <select className={control} name="assignedTo" required defaultValue={initial ?? ''}>
          <option value="" disabled>Choose a reviewer</option>
          {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label htmlFor="private-neededBy" className={label}><span>Needed by</span>
        <Input type="date" id="private-neededBy" name="neededBy" defaultValue={due ?? ''} />
      </label>
    </div>
  );
}

export function RecordPicker({ org, owner, usage = false, onSubject }: {
  org: string; owner: boolean; usage?: boolean; onSubject?: (subject: Subject) => void;
}) {
  const [subject, setSubject] = useState<Subject>(usage ? 'ticket' : 'equipment');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const results = useQuery({
    ...live, queryKey: [...keys(org), 'subjects', subject, term], enabled: subject !== 'shop',
    queryFn: () => choices(org, subject, term),
  });
  return (
    <div className="min-w-0 space-y-3">
      <label className={label}><span>{usage ? 'Use on' : 'Document belongs to'}</span>
        <select className={control} name="subject" value={subject} onChange={e => {
          const value = subjectSchema.parse(e.target.value);
          setSubject(value); onSubject?.(value); setSearch(''); setTerm('');
        }}>
          {subjectSchema.options.filter(t => !['acquisition', 'rental', 'transport'].includes(t) && (owner || t !== 'paper') && (!usage || (t !== 'shop' && t !== 'customer')))
            .map(t => <option key={t} value={t}>{subjects[t]}</option>)}
        </select>
      </label>
      {subject !== 'shop' && (
        <>
          <div className="flex gap-2">
            <Input placeholder="Find a record by name or number" aria-label="Search records" value={search}
              maxLength={100} onChange={e => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); setTerm(search.trim()); } }} />
            <Button type="button" variant="outline" onClick={() => setTerm(search.trim())}>Find</Button>
          </div>
          <label className={label}><span>Record</span>
            <select key={subject + term} className={control} name="subjectId" defaultValue="" required>
              <option value="" disabled>{results.isPending ? 'Looking up records…' : !results.data?.length
                ? 'No matching records' : 'Select a record'}</option>
              {results.data?.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </label>
          {results.isError && <Button type="button" variant="link" onClick={() => void results.refetch()}>Retry lookup</Button>}
          {results.data?.length === 40 && <p className="text-xs text-muted-foreground">Showing the first 40 matches. Refine your search to see more.</p>}
        </>
      )}
    </div>
  );
}

export function CreateDocument({ org, owner, people, user, context, recordName, cancel, save, busy }: {
  org: string; owner: boolean; people: Choice[]; user?: string; context?: Context; recordName: string | null;
  cancel: () => void; save: (fields: Record<string, string>) => void; busy: boolean;
}) {
  const [subject, setSubject] = useState(context?.subject);
  return (
    <form className={panel + ' mx-auto max-w-2xl'} autoComplete="off" onSubmit={event => {
      event.preventDefault();
      const fields: Record<string, string> = {};
      new FormData(event.currentTarget).forEach((value, key) => { if (typeof value === 'string' && value.trim()) fields[key] = value.trim(); });
      save({ ...fields, ...context });
    }}>
      <h2 className="text-lg font-semibold">New private document</h2>
      <p className="text-sm text-muted-foreground">Start a record even if the file is missing. Add the first version after saving.</p>
      <fieldset className="min-w-0 space-y-4" disabled={busy}>
        {context ? <p className="text-sm">{subjects[context.subject]} · <strong>{recordName}</strong></p>
          : <RecordPicker org={org} owner={owner} onSubject={setSubject} />}
        <div className={pair}>
          <label className={label}><span>Document type</span>
            <select name="kind" className={control} required defaultValue="">
              <option value="" disabled>Choose a type</option>
              {Object.entries(subject === 'transport' ? { ...transportKinds, other: documentKinds.other } : documentKinds)
                .filter(([key]) => key !== 'rental_photo' && (subject === 'transport' || !(key in transportKinds))).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          <label htmlFor="private-title" className={label}><span>Title</span>
            <Input id="private-title" name="title" required maxLength={120} placeholder="Short, recognizable name" />
          </label>
        </div>
        <label htmlFor="private-purpose" className={label}><span>Purpose and covered use</span>
          <Textarea id="private-purpose" name="purpose" maxLength={600} placeholder="What should the reviewer check? Leave out account numbers." />
        </label>
        <Reviewer key={subject === 'paper' ? 'owner' : 'all'}
          people={subject === 'paper' ? people.filter(person => person.owner) : people} initial={user} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={cancel}>Cancel</Button>
          <Button type="submit">{busy ? 'Saving…' : 'Create record'}</Button>
        </div>
      </fieldset>
    </form>
  );
}

export function UploadFields() {
  return (
    <>
      <label htmlFor="private-file" className={label}><span>Original file</span>
        <Input type="file" id="private-file" name="file" accept={fileTypes} required />
      </label>
      <p className="text-xs text-muted-foreground">PDF, JPEG or PNG up to 10 MB. Each upload requires its own review.</p>
      <div className={pair}>
        <label htmlFor="private-validFrom" className={label}><span>Valid from</span><Input type="date" id="private-validFrom" name="validFrom" /></label>
        <label htmlFor="private-expiresOn" className={label}><span>Expires on</span><Input type="date" id="private-expiresOn" name="expiresOn" /></label>
      </div>
      <label htmlFor="private-reviewOn" className={label}><span>Next review</span><Input type="date" id="private-reviewOn" name="reviewOn" /></label>
      <label htmlFor="private-terms" className={label}><span>Coverage or limitations for this version</span>
        <Textarea id="private-terms" name="terms" maxLength={600} placeholder="Covered assets, work, exclusions or verification reference" />
      </label>
    </>
  );
}
