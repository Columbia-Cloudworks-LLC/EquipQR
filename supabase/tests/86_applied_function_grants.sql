-- These signatures were deployed to preview before the promotion review.
-- Check the effective catalog after all later migrations, including replacements.
BEGIN;
SELECT plan(12);

SELECT ok(
  has_function_privilege('authenticated', signature, 'EXECUTE') = client_access
  AND NOT has_function_privilege('anon', signature, 'EXECUTE')
  AND (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = signature::regprocedure) = is_private,
  signature || ' retains the reviewed role and execution mode'
)
FROM (VALUES
  ('public.create_team_with_customer(jsonb,text)', false, true),
  ('private_evidence.manage(uuid,text,jsonb)', true, true),
  ('public.private_evidence(uuid,text,jsonb)', false, true),
  ('public.equipment_trade(uuid,text,jsonb)', false, true),
  ('equipment_trade.manage(uuid,text,jsonb)', true, true),
  -- 20261230195322 routes calls through the audited return handler.
  ('equipment_rental.manage(uuid,text,jsonb)', true, false),
  ('equipment_rental.manage_rental_returns(uuid,text,jsonb)', true, true),
  ('public.equipment_rental(uuid,text,jsonb)', false, true),
  ('equipment_transport.manage(uuid,text,jsonb)', true, true),
  ('public.equipment_transport(uuid,text,jsonb)', false, true),
  ('equipment_finance.manage(uuid,text,jsonb)', true, true),
  ('public.equipment_financing(uuid,text,jsonb)', false, true)
) AS reviewed(signature, is_private, client_access);

SELECT * FROM finish();
ROLLBACK;
