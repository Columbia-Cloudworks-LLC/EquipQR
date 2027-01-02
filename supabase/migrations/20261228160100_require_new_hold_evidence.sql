-- Preserve the save and payer checks from 20261228005013. Clearing a hold
-- must provide new evidence in the same revision as the release.
create or replace function repair_desk.save_paper(org uuid,actor uuid,rights jsonb,config jsonb,params jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  doc jsonb := '{"reference":"","customer":"","equipment":"","serial":"","serviceDate":"","author":"","notes":""}'::jsonb
    || (params->'paper');
  target uuid := (params->>'id')::uuid;
  team uuid := nullif(doc->>'teamId','')::uuid;
  prior repair_desk.slips;
  saved repair_desk.slips;
  held boolean;
  changed_hold boolean;
  destination jsonb;
begin
  if target is null or jsonb_typeof(doc) is distinct from 'object' or length(doc::text)>200000
    or jsonb_typeof(doc->'holds') is distinct from 'array' or jsonb_typeof(doc->'lines') is distinct from 'array'
    or coalesce(doc->>'disposition','') not in ('invoice','billed','internal')
    or coalesce(length(doc->>'reference'),0)>160 then raise exception 'Check the paper fields.'; end if;
  if jsonb_array_length(doc->'lines')>250 or exists(select from jsonb_array_elements(doc->'holds') reason
      where jsonb_typeof(reason)<>'string' or btrim(reason#>>'{}')='') then raise exception 'Check the lines or holds.'; end if;
  -- Drafts accept blank values but never an incompatible shape. A malformed
  -- draft must not prevent everyone on that team from loading their desk.
  if exists(select from unnest(array['reference','customer','equipment','serial','serviceDate','author','notes',
      'teamId','equipmentId','workOrderId','performerId','po','related','invoiceDate','dueDate','reviewNote','newVisitReason','matchEvidence']) k
      where doc ? k and jsonb_typeof(doc->k)<>'string')
    or exists(select from unnest(array['approvedCents','ceilingCents']) k
      where doc ? k and (jsonb_typeof(doc->k)<>'number' or doc->>k !~ '^-?[0-9]{1,10}$'))
    or (doc ? 'ceilingIncludesTax' and jsonb_typeof(doc->'ceilingIncludesTax')<>'boolean')
    or (doc ? 'taxTreatment' and coalesce(doc->>'taxTreatment','') not in ('taxable','exempt'))
    or exists(select from unnest(array['source','holdDetails']) k where doc ? k and jsonb_typeof(doc->k)<>'object')
    or (doc ? 'meter' and jsonb_typeof(doc->'meter')<>'number')
    or (doc ? 'approximate' and jsonb_typeof(doc->'approximate')<>'boolean')
    or (doc ? 'newEquipment' and exists(select from unnest(array['name','serial','manufacturer','model','location']) k
      where jsonb_typeof(doc->'newEquipment'->k) is distinct from 'string')) then
    raise exception 'Check the paper fields.';
  end if;
  if exists(select from jsonb_each(doc->'source') v where jsonb_typeof(v.value)<>'string')
    or exists(select from jsonb_each(doc->'holdDetails') v where jsonb_typeof(v.value)<>'string') then
    raise exception 'Keep source and hold details as written text.';
  end if;
  if exists(select from jsonb_array_elements(doc->'lines') l
      where coalesce(l->>'kind','') not in ('labor','travel','mileage','part','supply','fee','credit')
        or coalesce(l->>'usage','') not in ('stock','prior','outside','none','restock')
        or exists(select from unnest(array['id','description','unit','priceSource']) k where jsonb_typeof(l->k) is distinct from 'string')
        or exists(select from unnest(array['itemId','source','priorId','evidence','includedPieces']) k where l ? k and jsonb_typeof(l->k)<>'string')
        or jsonb_typeof(l->'quantity') is distinct from 'number'
        or exists(select from unnest(array['waived','priorRequired','needsReview']) k
          where l ? k and jsonb_typeof(l->k)<>'boolean')
        or (l ? 'base' and coalesce(l->>'base','') not in ('labor','materials','subtotal'))
        or exists(select from unnest(array['priceCents','stockQuantity','costCents','markupBps','percentBps']) k
          where l ? k and not (k='priceCents' and l->k='null'::jsonb)
            and (jsonb_typeof(l->k)<>'number' or l->>k !~ '^-?[0-9]{1,10}$'))) then
    raise exception 'Check the line fields.';
  end if;
  if team is not null and not (rights->'teamIds' ? team::text) then raise exception 'Team unavailable.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('paper:'||target,0));
  select * into prior from repair_desk.slips s where s.id=target and s.organization_id=org for update;
  if found then
    if not repair_desk.can_read_paper(prior,actor,rights) then raise exception 'Paper unavailable.' using errcode='42501'; end if;
    if prior.paper ? 'source' and prior.paper->'source' is distinct from doc->'source' then
      raise exception 'Keep the original imported paper unchanged. Record corrections as evidence.';
    end if;
    if prior.paper=doc then return repair_desk.paper_summary(prior); end if;
    -- A provider rejection leaves the completed visit in ready. The only permitted
    -- change is an explicit reconfirmation of the current payer at this revision.
    if prior.state = 'ready' then
      if rights->>'invoice' is distinct from 'true' or prior.claim is not null or prior.receipt is not null
          or prior.job_id is null or prior.team_id is distinct from team
          or prior.paper->>'disposition' is distinct from 'invoice' then
        raise exception 'Invoice access and an unclaimed recorded visit are required.' using errcode='42501';
      end if;
      if prior.revision is distinct from (params->>'revision')::integer
          or (prior.paper - 'matchEvidence') is distinct from (doc - 'matchEvidence') then
        raise exception 'Only the payer can be reconfirmed on a recorded visit. Reload the latest paper.';
      end if;
      destination:=repair_desk.paper_destination(org,team);
      if nullif(btrim(destination->>'customerId'),'') is null or nullif(btrim(destination->>'payer'),'') is null
        or doc->>'matchEvidence' is distinct from concat_ws(E'\n',nullif(prior.paper->>'matchEvidence',''),
          'QuickBooks payer reconfirmed · '||translate(destination->>'payer',E'\r\n','  ')||' · revision '||prior.revision)
        or (not repair_desk.paper_customer_matches(org,team,doc->>'customer',config)
          and not exists(select from jsonb_array_elements(config->'confirmations') c
            where c->>'_id'=target::text and c->>'reference'=doc->>'reference'
              and c->>'_team'=team::text and c->>'_customer'=doc->>'customer'
              and c->'_destination'=destination)) then
        raise exception 'Verify the current QuickBooks payer and customer match before confirming again.';
      end if;
      update repair_desk.slips set paper=doc,payer_binding=destination,revision=prior.revision+1,
          updated_at=clock_timestamp()
        where id=target and organization_id=org returning * into strict saved;
      insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
        values(org,target,actor,'match',jsonb_build_object('previous',prior.payer_binding,'destination',destination,
          'asWritten',doc->>'customer','reason',doc->>'matchEvidence'));
      return repair_desk.paper_summary(saved);
    end if;
    if prior.state not in ('draft','held') then raise exception 'This slip is already recorded.'; end if;
    if prior.job_id is not null and (
      (prior.paper - array['holds','reviewNote','lines','invoiceDate','dueDate','approvedCents','ceilingCents',
          'po','notes','related','customer','author','disposition',
          'newVisitReason','holdDetails','matchEvidence','taxTreatment','ceilingIncludesTax'])
        is distinct from (doc - array['holds','reviewNote','lines','invoiceDate','dueDate','approvedCents','ceilingCents',
          'po','notes','related','customer','author','disposition',
          'newVisitReason','holdDetails','matchEvidence','taxTreatment','ceilingIncludesTax'])
      or (jsonb_array_length(prior.moves)>0 and
          repair_desk.paper_stock_key(prior.paper)<>repair_desk.paper_stock_key(doc))) then
      raise exception 'Stock already recorded. Keep the original job and stock lines.';
    end if;
    changed_hold:=not (doc->'holds' @> (prior.paper->'holds'));
    if changed_hold and (
      nullif(btrim(doc->>'reviewNote'),'') is null or
      btrim(doc->>'reviewNote') is not distinct from btrim(prior.paper->>'reviewNote')
    ) then
      raise exception 'Record the evidence for releasing the hold.';
    end if;
  end if;
  if (params->>'revision')::integer is distinct from coalesce(prior.revision,0) then
    raise exception 'Another version is saved. Reload this paper before editing.';
  end if;
  perform repair_desk.check_paper_job(org,team,doc);
  held:=jsonb_array_length(doc->'holds')>0;
  destination:=case when prior.id is null or prior.team_id is distinct from team or
      (nullif(btrim(doc->>'matchEvidence'),'') is not null and doc->>'matchEvidence' is distinct from prior.paper->>'matchEvidence')
    then repair_desk.paper_destination(org,team) else prior.payer_binding end;
  insert into repair_desk.slips as s(id,organization_id,team_id,created_by,paper,state,owner_label,reserved_job,payer_binding)
  values(target,org,team,actor,doc,case when held then 'held' else 'draft' end,
    case when held then config->>'reviewer' end,coalesce(prior.job_id,nullif(doc->>'workOrderId','')::uuid),destination)
  on conflict(id) do update set team_id=excluded.team_id,revision=s.revision+1,updated_at=clock_timestamp(),
    paper=excluded.paper,state=excluded.state,owner_label=excluded.owner_label,reserved_job=excluded.reserved_job,payer_binding=excluded.payer_binding
  where s.organization_id=org and s.revision=prior.revision returning * into saved;
  if not found then raise exception 'Paper unavailable.'; end if;
  if held or changed_hold then
    insert into repair_desk.paper_events(organization_id,slip_id,actor,action,evidence)
      values(org,target,actor,case when changed_hold then 'resolve' else 'hold' end,
        jsonb_build_object('from',prior.paper->'holds','to',doc->'holds','reason',doc->>'reviewNote','owner',saved.owner_label,
          'details',doc->'holdDetails','match',doc->>'matchEvidence'));
  end if;
  return repair_desk.paper_summary(saved);
exception when unique_violation then
  raise exception 'This reference or completed job has already been entered. Open its saved slip.';
end $$;
