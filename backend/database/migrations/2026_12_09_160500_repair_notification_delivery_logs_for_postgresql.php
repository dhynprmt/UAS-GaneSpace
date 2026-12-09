<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Repair the PostgreSQL delivery-log table imported with an incomplete
     * schema. The production table was confirmed empty before this repair.
     */
    public function up(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::transaction(function (): void {
            DB::statement(<<<'SQL'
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
                    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP(6) NULL
            SQL);

            DB::statement(<<<'SQL'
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
                    ALTER COLUMN updated_at TYPE TIMESTAMP(6) USING updated_at::TIMESTAMP(6)
            SQL);

            // Match the FK column to the actual notifications.id type. This
            // also supports a Neon schema imported from an older MySQL database.
            DB::statement(<<<'SQL'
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
                $notification_type$
            SQL);

            DB::statement(<<<'SQL'
                ALTER TABLE public.notification_delivery_logs
                    ALTER COLUMN id SET NOT NULL,
                    ALTER COLUMN user_id SET NOT NULL,
                    ALTER COLUMN channel SET NOT NULL,
                    ALTER COLUMN template_key SET NOT NULL,
                    ALTER COLUMN delivery_status SET DEFAULT 'queued',
                    ALTER COLUMN delivery_status SET NOT NULL,
                    ALTER COLUMN attempts SET DEFAULT 0,
                    ALTER COLUMN attempts SET NOT NULL
            SQL);

            DB::statement('CREATE SEQUENCE IF NOT EXISTS public.notification_delivery_logs_id_seq AS BIGINT');
            DB::statement("ALTER TABLE public.notification_delivery_logs ALTER COLUMN id SET DEFAULT nextval('public.notification_delivery_logs_id_seq'::regclass)");
            DB::statement('ALTER SEQUENCE public.notification_delivery_logs_id_seq OWNED BY public.notification_delivery_logs.id');

            DB::statement(<<<'SQL'
                DO $repair$
                BEGIN
                    IF NOT EXISTS (
                        SELECT 1
                        FROM pg_constraint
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
                $repair$
            SQL);

            DB::statement('CREATE INDEX IF NOT EXISTS ix_notification_delivery_logs_user_id_created_at ON public.notification_delivery_logs (user_id, created_at)');
            DB::statement('CREATE INDEX IF NOT EXISTS ix_notification_delivery_logs_notification_id ON public.notification_delivery_logs (notification_id)');
            DB::statement('CREATE INDEX IF NOT EXISTS ix_notification_delivery_logs_delivery_status_created_at ON public.notification_delivery_logs (delivery_status, created_at)');

            // Preserve orphaned legacy jobs but prevent the live worker from
            // consuming them. Their original delivery IDs are reserved below.
            DB::statement(<<<'SQL'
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
                  )
            SQL);

            // Never reuse IDs referenced by quarantined legacy jobs.
            DB::statement(<<<'SQL'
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
                FROM sequence_state
            SQL);
        });
    }

    /**
     * This is a corrective production migration. Its schema/data repair is
     * intentionally not reversed by rollback to avoid reintroducing the defect.
     */
    public function down(): void
    {
        // Intentionally irreversible.
    }
};
