<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('faculties') && ! Schema::hasColumn('faculties', 'skp_target')) {
            Schema::table('faculties', function (Blueprint $table) {
                $table->unsignedSmallInteger('skp_target')->default(100)->after('is_active');
            });
        }

        if (Schema::hasTable('events')) {
            Schema::table('events', function (Blueprint $table) {
                if (! Schema::hasColumn('events', 'has_skp')) {
                    $table->boolean('has_skp')->default(false)->after('capacity');
                }
                if (! Schema::hasColumn('events', 'skp_points')) {
                    $table->unsignedSmallInteger('skp_points')->default(0)->after('has_skp');
                }
            });
        }

        if (! Schema::hasTable('skp_claims')) {
            Schema::create('skp_claims', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('registration_id');
                $table->unsignedBigInteger('event_id');
                $table->unsignedBigInteger('student_user_id');
                $table->unsignedSmallInteger('skp_points');
                $table->string('status', 20)->default('pending'); // pending, approved, rejected
                $table->json('proof_paths');
                $table->text('student_notes')->nullable();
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

                $table->unique('registration_id', 'uq_skp_claims_registration');
                $table->index(['event_id', 'status'], 'ix_skp_claims_event_status');
                $table->index(['student_user_id', 'status'], 'ix_skp_claims_student_status');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('skp_claims');

        if (Schema::hasTable('events')) {
            Schema::table('events', function (Blueprint $table) {
                if (Schema::hasColumn('events', 'skp_points')) {
                    $table->dropColumn('skp_points');
                }
                if (Schema::hasColumn('events', 'has_skp')) {
                    $table->dropColumn('has_skp');
                }
            });
        }

        if (Schema::hasTable('faculties') && Schema::hasColumn('faculties', 'skp_target')) {
            Schema::table('faculties', function (Blueprint $table) {
                $table->dropColumn('skp_target');
            });
        }
    }
};