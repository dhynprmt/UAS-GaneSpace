<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('study_programs') && ! Schema::hasColumn('study_programs', 'sempro_target')) {
            Schema::table('study_programs', function (Blueprint $table) {
                $table->unsignedTinyInteger('sempro_target')->default(10)->after('is_active');
            });
        }

        if (! Schema::hasTable('sempro_attendances')) {
            Schema::create('sempro_attendances', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('registration_id');
                $table->unsignedBigInteger('event_id');
                $table->unsignedBigInteger('student_user_id');
                $table->string('watched_title', 250);
                $table->string('presenter_name', 160);
                $table->text('summary_notes');
                $table->json('proof_paths');
                $table->string('status', 20)->default('pending'); // pending, approved, rejected
                $table->unsignedTinyInteger('submission_count')->default(1);
                $table->unsignedBigInteger('reviewed_by')->nullable();
                $table->dateTime('reviewed_at', 6)->nullable();
                $table->text('rejection_reason')->nullable();
                $table->dateTime('created_at', 6)->nullable();
                $table->dateTime('updated_at', 6)->nullable();

                $table->foreign('registration_id')->references('id')->on('registrations')->cascadeOnDelete();
                $table->foreign('event_id')->references('id')->on('events')->cascadeOnDelete();
                $table->foreign('student_user_id')->references('id')->on('users')->cascadeOnDelete();
                $table->foreign('reviewed_by')->references('id')->on('users')->nullOnDelete();

                $table->unique('registration_id', 'uq_sempro_attendances_registration');
                $table->index(['event_id', 'status'], 'ix_sempro_attendances_event_status');
                $table->index(['student_user_id', 'status'], 'ix_sempro_attendances_student_status');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('sempro_attendances');

        if (Schema::hasTable('study_programs') && Schema::hasColumn('study_programs', 'sempro_target')) {
            Schema::table('study_programs', function (Blueprint $table) {
                $table->dropColumn('sempro_target');
            });
        }
    }
};