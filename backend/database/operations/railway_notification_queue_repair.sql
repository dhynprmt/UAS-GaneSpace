-- GaneSpace / Neon PostgreSQL queue repair
-- Run once in Neon SQL Editor. This script is transactional and preserves
-- all existing notification, user, event, and job payload records.
-- It repairs notification_delivery_logs and quarantines orphaned legacy jobs.

BEGIN;

-- Ensure the table has every column required by the Laravel migration.
ALTER TABLE public.notification_delivery_logs
    ADD COLUMN IF NOT EXISTS id BIGINT,
    ADD COLUMN IF NOT EXISTS user_id BIGINT,
    ADD COLUMN IF NOT EXISTS notification_id UUID NULL,
    ADD COLUMN IF NOT EXISTS channel VARCHAR(20),
    ADD COLUMN IF NOT EXISTS template_key VARCHAR(80),
    ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(20) DEFAULT 'queued',
    ADD COLUMN IF NOT EXISTS recipient_email VARCHAR(254),
    ADD COLUMN IF NOT EXISTS attempts SMALLINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS provider_message_id VARCHAR(200),
    ADD COLUMN IF NOT EXISTS last_error_redacted TEXT,
    ADD COLUMN IF NOT EXISTS sent_at TIMESTAMP(6) NULL,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMP(6) NULL,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP(6) NULL;

-- Normalize the scalar columns used by the Laravel service.
ALTER TABLE public.notification_delivery_logs
    ALTER COLUMN id TYPE BIGINT USING id::BIGINT,
    ALTER COLUMN user_id TYPE BIGINT USING user_id::BIGINT,
    ALTER COLUMN attempts TYPE SMALLINT USING attempts::SMALLINT,
    ALTER COLUMN channel TYPE VARCHAR(20) USING channel::VARCHAR(20),
    ALTER COLUMN template_key TYPE VARCHAR(80) USING template_key::VARCHAR(80),
    ALTER COLUMN delivery_status TYPE VARCHAR(20) USING delivery_status::VARCHAR(20),
    ALTER COLUMN recipient_email TYPE VARCHAR(254) USING recipient_email::VARCHAR(254),
    ALTER COLUMN provider_message_id TYPE VARCHAR(200) USING provider_message_id::VARCHAR(200),
    ALTER COLUMN sent_at TYPE TIMESTAMP(6) USING sent_at::TIMESTAMP(6),
    ALTER COLUMN created_at TYPE TIMESTAMP(6) USING created_at::TIMESTAMP(6),
    ALTER COLUMN updated_at TYPE TIMESTAMP(6) USING updated_at::TIMESTAMP(6);

-- Match notification_id to the actual public.notifications.id type. This
-- supports both a fresh UUID schema and a PostgreSQL schema imported from
-- an older MySQL database where the ID may be character(36).
DO $notification_type$
DECLARE
    notification_id_type TEXT;
BEGIN
    SELECT format_type(a.atttypid, a.atttypmod)
    INTO notification_id_type
    FROM pg_attribute AS a
    JOIN pg_class AS c ON c.oid = a.attrelid
    JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'notifications'
      AND a.attname = 'id'
      AND a.attnum > 0
      AND NOT a.attisdropped;

    IF notification_id_type IS NULL THEN
        RAISE EXCEPTION 'public.notifications.id was not found';
    END IF;

    EXECUTE format(
        'ALTER TABLE public.notification_delivery_logs ALTER COLUMN notification_id TYPE %s USING NULLIF(BTRIM(notification_id::TEXT), '''')::%s',
        notification_id_type,
        notification_id_type
    );
END;
$notification_type$;

ALTER TABLE public.notification_delivery_logs
    ALTER COLUMN id SET NOT NULL,
    ALTER COLUMN user_id SET NOT NULL,
    ALTER COLUMN channel SET NOT NULL,
    ALTER COLUMN template_key SET NOT NULL,
    ALTER COLUMN delivery_status SET DEFAULT 'queued',
    ALTER COLUMN delivery_status SET NOT NULL,
    ALTER COLUMN attempts SET DEFAULT 0,
    ALTER COLUMN attempts SET NOT NULL;

-- Restore PostgreSQL auto-increment. Reserve IDs 1-14 because the old jobs
-- still reference them; the next new delivery log will receive ID >= 15.
CREATE SEQUENCE IF NOT EXISTS public.notification_delivery_logs_id_seq AS BIGINT;
ALTER TABLE public.notification_delivery_logs
    ALTER COLUMN id SET DEFAULT nextval('public.notification_delivery_logs_id_seq'::regclass);
ALTER SEQUENCE public.notification_delivery_logs_id_seq
    OWNED BY public.notification_delivery_logs.id;

DO $repair$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.notification_delivery_logs'::regclass
          AND contype = 'p'
    ) THEN
        ALTER TABLE public.notification_delivery_logs
            ADD CONSTRAINT notification_delivery_logs_pkey PRIMARY KEY (id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.notification_delivery_logs'::regclass
          AND conname = 'notification_delivery_logs_user_id_foreign'
    ) THEN
        ALTER TABLE public.notification_delivery_logs
            ADD CONSTRAINT notification_delivery_logs_user_id_foreign
            FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.notification_delivery_logs'::regclass
          AND conname = 'notification_delivery_logs_notification_id_foreign'
    ) THEN
        ALTER TABLE public.notification_delivery_logs
            ADD CONSTRAINT notification_delivery_logs_notification_id_foreign
            FOREIGN KEY (notification_id) REFERENCES public.notifications(id) ON DELETE SET NULL;
    END IF;
END;
$repair$;

CREATE INDEX IF NOT EXISTS ix_notification_delivery_logs_user_id_created_at
    ON public.notification_delivery_logs (user_id, created_at);
CREATE INDEX IF NOT EXISTS ix_notification_delivery_logs_notification_id
    ON public.notification_delivery_logs (notification_id);
CREATE INDEX IF NOT EXISTS ix_notification_delivery_logs_delivery_status_created_at
    ON public.notification_delivery_logs (delivery_status, created_at);

-- Quarantine, do not delete, unattempted mail jobs with no matching delivery
-- record. Their payloads remain intact and the live worker will ignore them.
UPDATE public.jobs AS j
SET queue = 'ganespace-mail-quarantine'
WHERE j.queue = 'ganespace-mail'
  AND j.attempts = 0
  AND j.reserved_at IS NULL
  AND (regexp_match(
      j.payload::JSONB #>> '{data,command}',
      's:10:"deliveryId";i:([0-9]+);'
  ))[1] IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM public.notification_delivery_logs AS dl
      WHERE dl.id = ((regexp_match(
          j.payload::JSONB #>> '{data,command}',
          's:10:"deliveryId";i:([0-9]+);'
      ))[1])::BIGINT
  );

-- Keep the sequence ahead of both existing delivery rows and IDs referenced
-- by the quarantined jobs. This prevents an old job from ever matching a new
-- student's delivery record if someone accidentally requeues it later.
WITH sequence_state AS (
    SELECT
        COALESCE((SELECT MAX(id) FROM public.notification_delivery_logs), 0) AS max_id,
        COALESCE((
            SELECT MAX(((regexp_match(
                j.payload::JSONB #>> '{data,command}',
                's:10:"deliveryId";i:([0-9]+);'
            ))[1])::BIGINT)
            FROM public.jobs AS j
            WHERE j.queue IN ('ganespace-mail', 'ganespace-mail-quarantine')
        ), 0) AS max_referenced_id
)
SELECT setval(
    'public.notification_delivery_logs_id_seq',
    GREATEST(max_id, max_referenced_id, 1),
    (max_id > 0 OR max_referenced_id > 0)
)
FROM sequence_state;

COMMIT;

-- Verification: expected active orphan count = 0; quarantined legacy jobs = 14.
SELECT queue, COUNT(*) AS total_jobs, MIN(id) AS min_job_id, MAX(id) AS max_job_id
FROM public.jobs
WHERE queue IN ('ganespace-mail', 'ganespace-mail-quarantine')
GROUP BY queue
ORDER BY queue;

SELECT
    column_default,
    is_nullable,
    data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'notification_delivery_logs'
  AND column_name = 'id';

SELECT last_value, is_called
FROM public.notification_delivery_logs_id_seq;

SELECT COUNT(*) AS active_orphan_jobs
FROM public.jobs AS j
WHERE j.queue = 'ganespace-mail'
  AND (regexp_match(
      j.payload::JSONB #>> '{data,command}',
      's:10:"deliveryId";i:([0-9]+);'
  ))[1] IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM public.notification_delivery_logs AS dl
      WHERE dl.id = ((regexp_match(
          j.payload::JSONB #>> '{data,command}',
          's:10:"deliveryId";i:([0-9]+);'
      ))[1])::BIGINT
  );
