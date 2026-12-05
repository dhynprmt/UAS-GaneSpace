<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('roles') && ! DB::table('roles')->where('slug', 'lecturer')->exists()) {
            $roleRow = [
                'slug' => 'lecturer',
                'name' => 'Dosen / Staff Prodi',
            ];

            if (Schema::hasColumn('roles', 'scope_type')) {
                $roleRow['scope_type'] = 'organization';
            }
            if (Schema::hasColumn('roles', 'description')) {
                $roleRow['description'] = 'Mengelola jadwal Seminar Proposal dan memvalidasi kehadiran Sempro mahasiswa.';
            }
            if (Schema::hasColumn('roles', 'created_at')) {
                $roleRow['created_at'] = now('UTC');
            }
            if (Schema::hasColumn('roles', 'updated_at')) {
                $roleRow['updated_at'] = now('UTC');
            }

            DB::table('roles')->insert($roleRow);
        }

        // Pastikan tipe acara "Seminar Proposal" tersedia di kategori academic
        if (Schema::hasTable('event_categories') && Schema::hasTable('event_types')) {
            $academicId = DB::table('event_categories')->where('slug', 'academic')->value('id');$hasSempro = DB::table('event_types')
                ->where('slug', 'seminar-proposal')
                ->orWhere('name', 'like', '%Seminar Proposal%')
                ->exists();

            if ($academicId && ! $hasSempro) {$typeRow = [
                    'event_category_id' => $academicId,
                    'slug' => 'seminar-proposal',
                    'name' => 'Seminar Proposal',
                ];
                if (Schema::hasColumn('event_types', 'is_active')) {
                    $typeRow['is_active'] = true;
                }
                if (Schema::hasColumn('event_types', 'created_at')) {
                    $typeRow['created_at'] = now('UTC');
                }
                if (Schema::hasColumn('event_types', 'updated_at')) {
                    $typeRow['updated_at'] = now('UTC');
                }
                DB::table('event_types')->insert($typeRow);
            }
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('roles')) {
            DB::table('roles')->where('slug', 'lecturer')->delete();
        }
    }
};