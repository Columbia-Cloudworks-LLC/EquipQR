BEGIN;
CREATE TABLE public.invitation_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id uuid NOT NULL REFERENCES public.organization_invitations ON DELETE CASCADE,
  revision timestamptz NOT NULL,
  organization_id uuid NOT NULL REFERENCES public.organizations ON DELETE CASCADE,
  actor uuid NOT NULL,
  recipient bytea NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  UNIQUE(invitation_id, revision)
);
CREATE INDEX invitation_delivery_actor ON public.invitation_deliveries(actor,started_at);
CREATE INDEX invitation_delivery_org ON public.invitation_deliveries(organization_id,started_at);
CREATE INDEX invitation_delivery_recipient ON public.invitation_deliveries(recipient,started_at);
ALTER TABLE public.invitation_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invitation_deliveries FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.invitation_deliveries TO service_role;

CREATE FUNCTION public.claim_invitation_delivery(p_id uuid,p_actor uuid,p_org uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  invite public.organization_invitations%ROWTYPE;
  prior public.invitation_deliveries%ROWTYPE;
  target bytea;
  delivery uuid;
BEGIN
  SELECT * INTO invite FROM public.organization_invitations WHERE id=p_id AND organization_id=p_org
    AND status='pending' AND expires_at>clock_timestamp() AND accepted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT FROM public.organization_members WHERE organization_id=p_org
    AND user_id=p_actor AND status='active' AND role IN ('owner','admin')) THEN RETURN NULL; END IF;
  target := sha256(convert_to(lower(btrim(invite.email)), 'UTF8'));
  SELECT * INTO prior FROM public.invitation_deliveries WHERE invitation_id=p_id AND revision=invite.updated_at;
  IF prior.sent_at IS NOT NULL THEN RETURN jsonb_build_object('state','sent'); END IF;
  IF prior.started_at>clock_timestamp()-interval '30 seconds' THEN RETURN jsonb_build_object('state','busy'); END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text, 31));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text, 32));
  PERFORM pg_advisory_xact_lock(hashtextextended(encode(target,'hex'), 33));
  IF (SELECT count(*) FROM public.invitation_deliveries WHERE actor=p_actor AND started_at>now()-interval '1 hour') >= 60
    OR (SELECT count(*) FROM public.invitation_deliveries WHERE organization_id=p_org AND started_at>now()-interval '1 hour') >= 200
    OR (SELECT count(*) FROM public.invitation_deliveries WHERE recipient=target AND started_at>now()-interval '1 hour') >= 5
    THEN RETURN jsonb_build_object('state','limited'); END IF;

  INSERT INTO public.invitation_deliveries(invitation_id,revision,organization_id,actor,recipient)
    VALUES(p_id,invite.updated_at,p_org,p_actor,target)
    ON CONFLICT(invitation_id,revision) DO UPDATE SET started_at=now()
    RETURNING id INTO delivery;
  RETURN (SELECT jsonb_build_object(
    'state','claimed','deliveryId',delivery,'email',lower(btrim(invite.email)),
    'role',invite.role,'message',invite.message,'token',invite.invitation_token,
    'organizationName',o.name,'logo',o.logo,'inviterName',coalesce(pr.name,'Team member'))
    FROM public.organizations o LEFT JOIN public.profiles pr ON pr.id=invite.invited_by
    WHERE o.id=p_org);
END;
$$;
REVOKE ALL ON FUNCTION public.claim_invitation_delivery(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_invitation_delivery(uuid,uuid,uuid) TO service_role;
COMMIT;
