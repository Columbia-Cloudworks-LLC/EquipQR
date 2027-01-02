-- Both the generated title and the reviewed submission must fit work_order_title_length.
-- Patch just these expressions so the existing function settings and permissions stay intact.
do $migration$
declare
  generate_draft text := pg_get_functiondef('shop_floor.refresh_pm(uuid)'::regprocedure);
  review_draft text := pg_get_functiondef('shop_floor.manage_pm_drafts(uuid,text,uuid,jsonb)'::regprocedure);
  generated_title constant text := $expr$left(checklist.name||' · '||e.name,150)$expr$;
  title_check constant text := $expr$length(params->>'title')>150$expr$;
begin
  if strpos(generate_draft, generated_title) = 0 or strpos(review_draft, title_check) = 0 then
    raise exception 'Unexpected PM draft definition. Check the title limits before migrating.';
  end if;
  execute replace(generate_draft, generated_title, $expr$left(checklist.name||' · '||e.name,100)$expr$);
  execute replace(review_draft, title_check, $expr$length(params->>'title')>100$expr$);
end
$migration$;

-- Refresh leaves an existing draft in place for its cycle. Repair only unissued titles.
update shop_floor.pm_drafts
set title = left(title, 100)
where work_order_id is null and length(title) > 100;
