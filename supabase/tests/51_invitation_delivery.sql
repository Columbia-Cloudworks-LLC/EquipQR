BEGIN;
SELECT plan(6);
CREATE TEMP TABLE ctx AS SELECT user_id actor, organization_id org,gen_random_uuid() invite FROM public.organization_members
  WHERE role='owner' AND status='active' LIMIT 1;
GRANT SELECT ON ctx TO service_role;
INSERT INTO public.organization_invitations(id,email,role,invited_by,organization_id)
  SELECT invite,'delivery-fixture@example.test','member',actor,org FROM ctx;
SET LOCAL ROLE service_role;
SELECT is(public.claim_invitation_delivery(invite,gen_random_uuid(),org),NULL,'caller must be active admin') FROM ctx;
SELECT is(public.claim_invitation_delivery(invite,actor,org)->>'email','delivery-fixture@example.test','trusted destination') FROM ctx;
SELECT is(public.claim_invitation_delivery(invite,actor,org)->>'state','busy','no overlapping attempt') FROM ctx;
UPDATE public.invitation_deliveries SET sent_at=now() WHERE invitation_id=(SELECT invite FROM ctx);
SELECT is(public.claim_invitation_delivery(invite,actor,org)->>'state','sent','retry does not send twice') FROM ctx;
SELECT is((SELECT count(*) FROM public.invitation_deliveries WHERE invitation_id=(SELECT invite FROM ctx)),1::bigint,'one committed delivery');
UPDATE public.organization_invitations SET status='expired' WHERE id=(SELECT invite FROM ctx);
SELECT is(public.claim_invitation_delivery(invite,actor,org),NULL,'expired invitations excluded') FROM ctx;
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
