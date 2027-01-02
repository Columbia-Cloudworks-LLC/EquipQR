# Disaster recovery plan

This document outlines the disaster recovery procedures for EquipQR, including how to restore the Supabase database from backups and point-in-time recovery (PITR).

## Table of contents

This page contains the following sections:

- [Overview](#overview)
- [Prerequisites](#prerequisites)
- [Backup Types](#backup-types)
- [Recovery Procedures](#recovery-procedures)
  - [Point-in-Time Recovery (PITR)](#point-in-time-recovery-pitr)
  - [Daily Backup Restoration](#daily-backup-restoration)
- [Step-by-Step Recovery Guide](#step-by-step-recovery-guide)
- [Post-Recovery Checklist](#post-recovery-checklist)
- [Logical backup and restore (pg_dump)](#logical-backup-and-restore-pg_dump)
- [Testing the Recovery Plan](#testing-the-recovery-plan)
- [Contact and Escalation](#contact-and-escalation)

---

## Overview

EquipQR uses Supabase as its backend platform, which provides robust backup and recovery capabilities:

| Environment | Project Ref | Purpose |
|-------------|-------------|---------|
| **Production** | `ymxkzronkhwxzcdcbnwq` | Live production database (also serves cloud preview via `supabase.equipqr.app`) |
| **Recovery drill** | New isolated target | Confirm the target identifier before restoring any files. |

### Recovery time objective (RTO)

The recovery time objective sets the following targets:

- **Target**: < 1 hour for critical data restoration
- **Actual**: Depends on database size and restoration method

### Recovery point objective (RPO)

To estimate the recovery gap, compare the timestamps of the latest verified database and file restore points. Record the oldest pending change on each affected phone separately. The server cannot recover work that never synced.

---

## Prerequisites

Before performing any recovery operation, ensure you have:

### 1. Access token

Generate a Supabase access token from the dashboard:

1. Go to [https://supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens)
2. Click **Generate new token**
3. Copy and store securely

### 2. Required permissions

A recovery needs the following permissions:

- **Organization Owner** or **Admin** role in Supabase
- Access to the Supabase Dashboard
- API access with `database:write` OAuth scope

### 3. Environment variables

Set these environment variables before running recovery commands:

```bash
# Set the project reference to the verified recovery target.
export PROJECT_REF="<verified-project-ref>"
```

### 4. Communication plan

Before starting recovery:
- [ ] Notify stakeholders of expected downtime
- [ ] Post status update on company communication channels
- [ ] Prepare incident report template

---

## Backup types

### Hosted database backups

Check the current plan, retention, last successful backup, and point-in-time recovery (PITR) window in the project dashboard. Record the observations with a timestamp before quoting a recovery objective. A project identifier or an enabled add-on alone cannot establish a usable restore point.

[Supabase database backups](https://supabase.com/docs/guides/platform/backups) include Storage metadata. Recover the object bytes from a separate file backup. Keep the database and file snapshots from the same write pause together.

---

## Recovery procedures

### Check current backup status

Before recovering, verify available backups:

```bash
# List all available backups
curl -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://api.supabase.com/v1/projects/$PROJECT_REF/database/backups"
```

**Example Response:**

```json
{
  "region": "us-east-1",
  "walg_enabled": true,
  "pitr_enabled": true,
  "backups": [
    {
      "is_physical_backup": true,
      "status": "COMPLETED",
      "inserted_at": "2026-01-13T00:00:00Z"
    }
  ],
  "physical_backup_data": {
    "earliest_physical_backup_date_unix": 1736640000,
    "latest_physical_backup_date_unix": 1736726400
  }
}
```

**Key Fields:**
- `pitr_enabled`: Whether PITR is available
- `earliest_physical_backup_date_unix`: Oldest point you can restore to
- `latest_physical_backup_date_unix`: Most recent restore point

---

## Point-in-Time Recovery (PITR)

PITR allows you to restore your database to any specific point in time within the retention window.

### When to use PITR

Use Point-in-Time Recovery in the following situations:

- Accidental data deletion (for example, `DELETE` without `WHERE` clause)
- Data corruption from a faulty migration
- Recovering from a specific incident with known timestamp
- Rolling back a bad deployment

### Step 1: Determine the recovery timestamp

Convert your target recovery time to a Unix timestamp.

**Option A: Using PowerShell (Windows)**

See the current [Bash workflow commands](https://github.com/Columbia-Cloudworks-LLC/EquipQR/blob/preview/docs/engineering/reference/bash-workflow-commands.md) for this operation.

**Option B: Using Bash (Linux/Mac)**

```bash
# Convert a specific date/time to Unix timestamp
# Example: January 13, 2026 at 2:30:00 PM UTC
date -d "2026-01-13T14:30:00Z" +%s
```

**Option C: Online Converter**

To convert a date to a Unix timestamp, use a local clock with an explicit time zone.

### Step 2: Verify recovery window

Ensure your target timestamp falls within the available recovery window:

```bash
curl -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://api.supabase.com/v1/projects/$PROJECT_REF/database/backups"
```

Check that your `recovery_time_target_unix` is:
- **Greater than** `earliest_physical_backup_date_unix`
- **Less than or equal to** `latest_physical_backup_date_unix`

### Step 3: Prepare for downtime

> ⚠️ **CRITICAL**: The project is **inaccessible** during the restoration process.

Before proceeding:
- [ ] Notify all users of maintenance window
- [ ] Stop all scheduled jobs and cron tasks
- [ ] Document current edge function states
- [ ] If using custom replication slots, drop them (Realtime is handled automatically)

### Step 4: Execute PITR restoration

```bash
# Set your recovery timestamp (in seconds since Unix epoch)
RECOVERY_TIMESTAMP="1736776200"  # Replace with your target timestamp

# Execute the restoration
curl -X POST "https://api.supabase.com/v1/projects/$PROJECT_REF/database/backups/restore-pitr" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{
    \"recovery_time_target_unix\": \"$RECOVERY_TIMESTAMP\"
  }"
```

**Expected Response:**

```json
{
  "status": "initiated",
  "message": "PITR restoration has been initiated"
}
```

### Step 5: Monitor restoration progress

Check the project status in the Supabase Dashboard or via API:

```bash
curl -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://api.supabase.com/v1/projects/$PROJECT_REF"
```

Wait for the status to return to `ACTIVE_HEALTHY`.

---

## Daily backup restoration

For projects without PITR, or when restoring from a specific daily backup.

### Step 1: List available backups

```bash
curl -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://api.supabase.com/v1/projects/$PROJECT_REF/database/backups"
```

### Step 2: Download backup file

If the backup includes a `download_url`, you can download it directly:

```bash
# Download the backup file
curl -o backup.sql.zip "DOWNLOAD_URL_FROM_RESPONSE"

# Extract the SQL file
unzip backup.sql.zip
```

### Step 3: Restore via dashboard

For daily backup restoration, use the Supabase Dashboard:

1. Navigate to **Project Settings** → **Database** → **Backups**
2. Select the backup for the chosen recovery point
3. Click **Restore**
4. Confirm the restoration

---

## Step-by-step recovery guide

### Scenario: Accidental data deletion

**Situation**: A user accidentally deleted critical equipment records at 2:30 PM UTC.

**Recovery Steps**:

See the current [Bash workflow commands](https://github.com/Columbia-Cloudworks-LLC/EquipQR/blob/preview/docs/engineering/reference/bash-workflow-commands.md) for this operation.

### Scenario: Bad migration deployment

A migration damaged records at 10 a.m. You need to roll back.

**Recovery Steps**:

1. Identify the exact time the migration started
2. Choose a PITR target one or two minutes before the migration
3. Fix the migration script
4. Re-apply the corrected migration

```bash
# Restore to 9:58 AM (2 minutes before the bad migration)
RECOVERY_TIMESTAMP=$(date -d "2026-01-13T09:58:00Z" +%s)

curl -X POST "https://api.supabase.com/v1/projects/$PROJECT_REF/database/backups/restore-pitr" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"recovery_time_target_unix\": \"$RECOVERY_TIMESTAMP\"}"
```

---

## Post-recovery checklist

After a successful restoration, complete these verification steps:

### Immediate actions

Complete the following checks right after the recovery:

- [ ] **Verify database connectivity**: Test API endpoints
- [ ] **Check data integrity**: Spot-check critical tables (equipment, work_orders, organizations)
- [ ] **Verify RLS policies**: Ensure Row Level Security is working correctly
- [ ] Sign in with a test account

### Application verification

```bash
# Verify the deep health endpoint (Supabase Edge Function, no auth required)
curl https://supabase.equipqr.app/functions/v1/healthcheck

# Check the public status page for aggregate service health
# https://status.equipqr.app
```

Continue with the following check:

- [ ] **Test critical workflows**:
  - [ ] Create new equipment
  - [ ] Create new work order
  - [ ] Upload images
  - [ ] Real-time updates working

### Edge Functions

Complete the following checks for Edge Functions:

- [ ] **Verify Edge Functions are operational**:
  - [ ] `send-invitation-email`
  - [ ] `geocode-location`
  - [ ] `quickbooks-*` functions (if applicable)
  - [ ] `export-report`
  - [ ] `export-work-orders-excel`

### Replication & subscriptions

Complete the following checks for replication and subscriptions:

- [ ] **Realtime subscriptions**: Test that real-time updates are working
- [ ] **Recreate custom replication slots**: If you had custom slots before recovery

### Documentation

Complete the following documentation tasks:

- [ ] **Update incident report**: Document the incident and recovery
- [ ] **Log the recovery**: Record timestamp, method used, and any issues
- [ ] **Notify stakeholders**: Confirm recovery is complete

---

## Logical backup and restore (pg_dump)

### Create an independent recovery copy

Use `dev/linux/backup-recovery.py` on a controlled Linux host with Python 3.11 or later, GnuPG, and compatible PostgreSQL clients. The script creates an encrypted archive. Configure scheduling, off-site retention, and alerts separately.

**Pause writes**

Verify the database host and Storage URL belong to the intended project. Pause writes and drain notification and export jobs. Keep workers paused during the capture. The catalog and row-count checks can miss updates that leave counts unchanged.

**Prepare storage**

Use a restricted, encrypted scratch volume for `TMPDIR`. Allow space for the full database dump and all object bytes. Keep the recipient private key in a separate recovery account. Import the public key and independently verify its fingerprint.

**Set credentials**

Inject `PGHOST`, `PGUSER`, `PGDATABASE`, `PGSSLMODE=verify-full`, `PGSSLROOTCERT`, and a protected `PGPASSFILE` through the job environment. Inject `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the approved secret store. Keep secrets out of logs and command arguments. Confirm the backup role can read every required schema, bucket, and role.

**Capture the archive**

Set `RECOVERY_FINGERPRINT` to the full public key fingerprint and `BACKUP_DIR` to a restricted destination. Run the following command.

```bash
python3 dev/linux/backup-recovery.py --recipient "$RECOVERY_FINGERPRINT" \
  --output "$BACKUP_DIR/equipqr-$(date -u +%Y%m%dT%H%M%SZ).tar.gpg"
```

**Verify delivery**

Record the reported SHA-256 digest in a separate protected log. Copy only the encrypted archive to independent storage with retention controls. Read it back and compare its digest. Resume writes and workers after capture. Alert on failed or late runs, missing objects, or a digest mismatch.

**Test the schedule**

Before enabling a schedule, validate the first hosted export and restore on a separate, isolated target. Verify that the storage account and recovery key remain accessible during a provider outage.

For a local drill, use a loopback API URL and pass `--local-container supabase_db_<local-project-id>`. Use only synthetic fixtures. The archive contains `db.dump`, `roles.sql` without passwords, `counts.txt`, numbered objects, and `manifest.json`. The manifest maps object bytes to buckets, paths, and content types. The manifest also records file hashes, database migration versions, anonymous function grants, and queue names.

### Verify the archive

Compare the protected archive digest before decrypting. Decrypt into fresh, encrypted scratch space on the isolated target. Stop if GnuPG reports an error. Extract only the expected regular files and compare every SHA-256 digest in `manifest.json` before loading data. Keep the recovery target disconnected from customer messaging, webhooks, payments, and scheduled jobs.

### Restore into a fresh Supabase Postgres instance

To restore into a fresh instance, complete the following steps:

1. Start the target from the same `supabase/postgres` image version as the source.
2. Apply roles with `psql -f roles.sql`. Compare existing role definitions with the source and review any conflicts.
3. **Clear the image's default privileges on `public` before restoring.** The
   Supabase image grants `anon`, `authenticated` and `service_role` default
   privileges on every new function, table and sequence in `public`. `pg_dump`
   records grants relative to Postgres built-in defaults, so it never emits the
   `REVOKE ... FROM anon` that the EquipQR migrations applied. Skip this step and every
   restored function becomes executable by `anon`. In the 2026-11-05 drill, 288
   functions became executable by `anon` against an expected 3.

   ```sql
   DO $$
   DECLARE r text;
   BEGIN
     FOREACH r IN ARRAY ARRAY['postgres', 'supabase_admin'] LOOP
       EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role', r);
       EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role', r);
       EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role', r);
     END LOOP;
   END $$;
   ```

   The dump's own `ALTER DEFAULT PRIVILEGES` entries restore the source's real
   defaults at the end of `pg_restore`.

4. Confirm the target is a new, disposable instance. Run `pg_restore -U supabase_admin -d postgres --clean --if-exists db.dump` there. Review each restore error. In particular, compare ownership of the `stripe_wrapper` foreign data wrapper with the source before enabling any integration.
5. Roll forward any migrations newer than the backup:
   `npx supabase migration up --db-url "postgresql://postgres:<password>@<host>:<port>/postgres?sslmode=disable"`.
   The CLI records each file's version, so later deploys skip them.

`pg_cron` lives in one database per cluster. Restoring into a database other than
`postgres` drops the `cron` schema and its jobs.

### Restore files and background jobs

**Restore the files**

Review the bucket settings in the manifest. Upload each numbered file through the Storage API using the original bucket, object path, and content type. If the target already contains the object metadata, use a separate empty bucket for the drill. Verify authorization and compare the SHA-256 digest of each downloaded object with its manifest entry. Test a private image from a permitted account and check denial from another organization before reopening access.

**Recreate queues**

Compare `pgmq.list_queues()` with the archived names. For the standard EquipQR queues, run `SELECT pgmq.create('notifications'), pgmq.create('exports');` for any missing queues. Verify both with `pgmq.metrics_all()`. A logical dump omits the extension-managed queue tables. Reconcile unfinished jobs using the application records before restarting workers.

**Verify secrets**

Check the separate recovery inventories for storage credentials, Vault keys, authentication settings, and Edge Function secrets. Keep those secrets out of the archive manifest.

### Verify the restore

A restore passes when every one of the following checks holds:

- Row counts match `counts.txt` before adding test data.
- Compare the full list of public functions available to `anon` with the manifest. Use the following query.

  ```sql
  SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND has_function_privilege('anon', p.oid, 'EXECUTE')
  ORDER BY 1;
  ```

The following check must also hold:

- Every `supabase/tests/*.sql` pgTAP file passes (pgTAP must be installed in `extensions`).
- `supabase_migrations.schema_migrations` lists the same latest version as the source.

---

## Testing the recovery plan

### Quarterly DR testing

Rehearse recovery quarterly in a new isolated environment. Keep production and the retired preview project out of the drill. Record the source and target identifiers, duration, coverage, and remaining gaps.

### Test checklist

Complete the following checks during a recovery test:

- [ ] Access token generation works
- [ ] Backup listing API returns valid data
- [ ] PITR timestamp conversion is accurate
- [ ] Recovery command executes successfully
- [ ] Post-recovery verification passes

### Document results

After each test, update this section with:
- Date of test
- Time to complete recovery
- Issues encountered
- Improvements identified

#### 2026-12-14 local recovery drill

The encrypted archive contained a synthetic labor record and a private image. A fresh PostgreSQL 17.6 target matched all 116 table counts, 342 migration versions, and three anonymous function grants. A download from a second private bucket matched the image digest. After recreating the two background queues and loading the required demo fixtures, all 744 assertions in 39 database test files passed. PostgreSQL refused to change ownership of `stripe_wrapper` to a role without superuser rights. Keep that integration disabled pending an ownership review.

This drill used local fixtures. Hosted PITR, external retention, rotation of recovery keys, live traffic, and device-only changes remain outside its scope.

#### 2026-11-05: local logical restore drill

The drill produced the following results:

- **Scope:** `pg_dump` of the local stack, restored into a fresh
  `supabase/postgres:17.6.1.165` container, then rolled forward with migration
  `20261105043341_remove_work_orders_team_id.sql`.
- **Time:** dump under 10 s; `pg_restore` 7 s (2.3 MB, 116 tables); roll-forward under 10 s.
- **Result:** row counts identical on all 116 tables; 695/695 pgTAP assertions pass after roll-forward.
- **Issue found:** restoring over the image-initialized `postgres` database made
  288 public functions executable by `anon` (expected 3). Fixed by step 3 of the
  restore procedure; ACLs then matched a clean restore exactly.
- **Not covered:** hosted daily backup and PITR restores. The quarterly test
  above still names the decommissioned staging project `olsdirkvvfegvclbpgrg`.

---

## Contact and escalation

### Internal contacts

The following people respond to a recovery:

| Role | Contact | Responsibility |
|------|---------|----------------|
| **Database Admin** | [TBD] | Execute recovery procedures |
| **DevOps Lead** | [TBD] | Coordinate recovery efforts |
| **Product Owner** | [TBD] | Stakeholder communication |

### Supabase support

Reach Supabase support through the following channels:

- **Dashboard**: [https://supabase.com/dashboard/support](https://supabase.com/dashboard/support)
- **Documentation**: [https://supabase.com/docs](https://supabase.com/docs)
- **Status Page**: [https://status.supabase.com](https://status.supabase.com)

### Escalation path

Escalate through the following levels:

1. **Level 1**: Attempt recovery using this guide
2. **Level 2**: Contact internal Database Admin
3. **Level 3**: Open Supabase support ticket (Pro/Team/Enterprise plans)
4. **Level 4**: Escalate to Supabase enterprise support (Enterprise plans)

---

## Appendix

### A. Quick reference commands

```bash
# Set environment
export SUPABASE_ACCESS_TOKEN="your-token"
export PROJECT_REF="ymxkzronkhwxzcdcbnwq"

# List backups
curl -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://api.supabase.com/v1/projects/$PROJECT_REF/database/backups"

# PITR Restore
curl -X POST "https://api.supabase.com/v1/projects/$PROJECT_REF/database/backups/restore-pitr" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"recovery_time_target_unix": "TIMESTAMP"}'
```

### B. unix timestamp conversion reference

The following table converts sample dates to Unix timestamps:

| Date (UTC) | Unix Timestamp |
|------------|----------------|
| 2026-01-13 00:00:00 | 1736726400 |
| 2026-01-13 12:00:00 | 1736769600 |
| 2026-01-14 00:00:00 | 1736812800 |

### C. Related documentation

The following pages cover related topics:

- [Deployment Guide](./deploy-equipqr.md)
- [Migrations Guide](../../engineering/how-to/write-database-migrations.md)
- [Local Supabase Development](../../engineering/how-to/develop-with-local-supabase.md)
- [Supabase Branch Secrets](./configure-supabase-branch-secrets.md)

---

**Last Updated**: January 2026  
**Document Owner**: EquipQR DevOps Team  
**Review Frequency**: Quarterly
