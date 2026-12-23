# Roll out Turnstile on EquipQR

Validate the client against the target widget before enabling CAPTCHA in Supabase Auth. The native setting affects password login, signup and recovery together.

## Configure the environments

Use a separate Managed widget for each environment. Keep production and preview credentials in their respective GitHub environments.

For production, select `main`, use `https://equipqr.app` and confirm that Supabase project `ymxkzronkhwxzcdcbnwq` matches the deployment.

For preview, select `preview`, use `https://preview.equipqr.app` and confirm that Supabase project `uzvtxxvgjzstndbyrwxg` matches the deployment.

### Store the widget credentials

Set `TURNSTILE_SITEKEY` as a GitHub environment variable. Deployment sync supplies the `VITE_` prefix. Store the matching private value in the environment secret `TURNSTILE_SECRET_KEY`.

### Set the public origin

Set `PUBLIC_SITE_URL` to the exact origin for the environment. Each Edge Function verifies the hostname and its own action. The actions are `privacy_request`, `operator_check_in` and `quick_form`.

### Test the forms

Run `npm run verify:csp -- --all --require-turnstile` on the built application with the isolated CI fixtures. Test expiry and retries on every form. Use [Cloudflare test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) only in isolated development. Test Auth signup, login and recovery with a local mailbox.

### Verify real responses

Verify a fresh challenge and rejection of a reused response in a controlled test. Check the Google authorization handoff. Keep rate limits and existing identity checks enabled.

### Check the deployment

Release the app and Edge Functions through the normal deployment pipeline. Confirm that the public client loads the correct widget for both password forms, and that the Edge credential matches the GitHub environment. Old tabs may need a refresh.

### Enable native verification

Run **Enable Turnstile for Supabase Auth** from the corresponding branch with its matching environment. The workflow checks the Edge credential before it updates the three Auth CAPTCHA settings. Verify that password requests without tokens fail and that the login and recovery paths still work. Keep response tokens, secrets and user credentials out of logs.

## Rotate or roll back

Use the [overlapping secret rotation window](https://developers.cloudflare.com/api/turnstile/widgets/methods/rotate-secret/) for planned rotations. Update the GitHub secret, apply deployment sync, then run the Auth workflow again before the old secret expires. Verify a new challenge for that environment.

For a failed rollout, stop promotion and restore the last working client, widget and matching credential as a set. Keep server checks in place. A client without Turnstile cannot authenticate with an Auth project requiring Turnstile.
