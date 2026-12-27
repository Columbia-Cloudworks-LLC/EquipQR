BEGIN;
SELECT plan(8);

SELECT ok(NOT has_function_privilege('anon', 'public.submit_privacy_intake(text,text,text,text,uuid,uuid)', 'EXECUTE'), 'anon cannot bypass verification');
SELECT ok(NOT has_function_privilege('authenticated', 'public.submit_privacy_intake(text,text,text,text,uuid,uuid)', 'EXECUTE'), 'members cannot bypass verification');
SELECT ok(has_function_privilege('service_role', 'public.submit_privacy_intake(text,text,text,text,uuid,uuid)', 'EXECUTE'), 'available to the verified handler');

SELECT is(public.submit_privacy_intake('intake@example.invalid', 'Test', 'access', NULL, NULL, gen_random_uuid())->>'forbidden', 'true', 'sharing requires active membership');
SELECT ok(public.submit_privacy_intake(' Intake@example.invalid ', 'Test', 'access', NULL, NULL, NULL) ? 'id', 'guest receives a reference');
SELECT is(public.submit_privacy_intake('intake@example.invalid', 'Test', 'access', NULL, NULL, NULL)->>'limited', 'true', 'normalized duplicate blocked');
UPDATE public.dsr_requests SET created_at = now() - interval '2 hours' WHERE requester_email = 'intake@example.invalid';
SELECT ok(public.submit_privacy_intake('intake@example.invalid', 'Test', 'access', NULL, NULL, NULL) ? 'id', 'same type allowed after an hour');
DO $$ BEGIN
  PERFORM public.submit_privacy_intake('intake@example.invalid', 'Test', 'correction', NULL, NULL, NULL);
END $$;
SELECT is(public.submit_privacy_intake('intake@example.invalid', 'Test', 'deletion', NULL, NULL, NULL)->>'limited', 'true', 'daily limit across request types');

SELECT * FROM finish();
ROLLBACK;
