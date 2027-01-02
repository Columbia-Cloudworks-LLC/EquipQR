-- Cancellation is not a completed service. Keep the submitted ticket linked
-- for history, but free the original cycle for a fresh review if still due.
create function shop_floor.release_cancelled_pm_cycle()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update shop_floor.pm_drafts
     set cycle='cancelled:' || new.id::text
   where organization_id=new.organization_id and work_order_id=new.id;
  return new;
end $$;
revoke all on function shop_floor.release_cancelled_pm_cycle() from public, anon, authenticated;

create trigger release_cancelled_pm_cycle
after update of status on public.work_orders
for each row when (new.status='cancelled' and old.status is distinct from new.status)
execute function shop_floor.release_cancelled_pm_cycle();

-- Includes cancellations that predate the trigger.
update shop_floor.pm_drafts d
   set cycle='cancelled:' || w.id::text
  from public.work_orders w
 where d.organization_id=w.organization_id and d.work_order_id=w.id and w.status='cancelled';
