import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { distinctModels, modelKey, unique, type Machine } from './libraryModel';

type Props = {
  machines:Machine[]; selected:string[]; onChange:(ids:string[])=>void; equipment?:string;
};

export function MachinePicker({machines,selected,onChange,equipment}:Props) {
  const [search,setSearch] = useState('');
  const [model,setModel] = useState('');
  const [team,setTeam] = useState('');
  const [limit,setLimit] = useState(30);
  const teams = new Map(machines.map(m=>[m.teamId ?? 'unassigned',m.team]));
  const unit = machines.find(m=>m.id===equipment);
  const filtered = machines.filter(m=>(!team || (m.teamId ?? 'unassigned')===team)
    && (!model || modelKey(m)===model)
    && [m.name,m.serial,m.make,m.model,m.team].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const visible = new Set(filtered.map(m=>m.id));
  const checked = new Set(selected);
  const selectStyle = 'h-10 min-w-0 w-full rounded-md border bg-background px-2 text-sm';
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong aria-live="polite">{checked.size} selected</strong>
      {unit && <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="h-auto min-h-9 whitespace-normal break-all" onClick={()=>onChange([unit.id])}>Only {unit.name}</Button>
        <Button size="sm" variant="outline" onClick={()=>{
          setModel(modelKey(unit));setTeam('');setSearch('');
          onChange(unique([...selected,...machines.filter(m=>modelKey(m)===modelKey(unit)).map(m=>m.id)]));
        }}>Add same model</Button>
      </div>}
    </div>
    <Input aria-label="Search equipment" placeholder="Name, model or serial number" value={search}
      onChange={e=>{setSearch(e.target.value);setLimit(30);}} />
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <select aria-label="Filter by model" className={selectStyle} value={model} onChange={e=>setModel(e.target.value)}>
        <option value="">All makes and models</option>
        {distinctModels(machines).map(m=><option key={modelKey(m)} value={modelKey(m)}>{m.make} {m.model}</option>)}
      </select>
      <select aria-label="Filter by team" className={selectStyle} value={team} onChange={e=>setTeam(e.target.value)}>
        <option value="">All teams</option>
        {[...teams].map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
    </div>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" onClick={()=>onChange(unique([...selected,...visible]))}>Select all {filtered.length} {filtered.length===1?'match':'matches'}</Button>
      <Button size="sm" variant="ghost" onClick={()=>onChange(selected.filter(id=>!visible.has(id)))}>Clear matches</Button>
    </div>
    <div className="max-h-60 divide-y overflow-y-auto rounded-md border">
      {filtered.slice(0,limit).map(m=><label key={m.id} className="flex items-center gap-3 p-2">
        <input type="checkbox" className="size-4 shrink-0" checked={checked.has(m.id)}
          onChange={e=>onChange(e.target.checked ? [...selected,m.id] : selected.filter(id=>id!==m.id))} />
        <span className="min-w-0 break-words">{m.name} · {m.serial}
          <span className="block text-xs text-muted-foreground">{m.make} {m.model} · {m.team}</span>
        </span>
      </label>)}
      {!filtered.length && <p className="p-3">No matching equipment.</p>}
      {limit<filtered.length && <Button variant="link" onClick={()=>setLimit(limit+30)}>Show more machines</Button>}
    </div>
  </div>;
}
