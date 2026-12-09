<?php

namespace Database\Seeders;

use App\Models\User;
use App\Services\RoleAssignmentService;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;

class DemoStudentSeeder extends Seeder
{
    public function run(): void
    {
        $email = 'mahasiswa@ganespace.test';
        $password = config('development_seed.student_password');
        if (! is_string($password) || strlen($password) < 12) {
            throw new \RuntimeException('Set GANESPACE_DEMO_STUDENT_PASSWORD before running this seeder.');
        }
        $name = 'Mahasiswa Demo Undiksha';
        $nim = '2415101099';

        // 1. Buat atau perbarui akun User (langsung aktif dan email terverifikasi)
        $user = User::query()->where('email', $email)->first() ?? new User();

        $userPayload = [
            'email' => $email,
            'password' => Hash::make($password),
        ];

        if (Schema::hasColumn('users', 'name')) {
            $userPayload['name'] = $name;
        }
        if (Schema::hasColumn('users', 'full_name')) {
            $userPayload['full_name'] = $name;
        }
        if (Schema::hasColumn('users', 'email_verified_at')) {
            $userPayload['email_verified_at'] = now();
        }
        if (Schema::hasColumn('users', 'account_status')) {
            $userPayload['account_status'] = 'active';
        }

        $user->forceFill($userPayload);
        $user->save();

        $superAdmin = User::query()->where('email', 'admin@example.test')->first() ?? $user;

        // 2. Siapkan data Fakultas, Jurusan, dan Prodi
        $facultyId = null;
        $departmentId = null;
        $studyProgramId = null;

        if (Schema::hasTable('faculties')) {
            $facultyId = DB::table('faculties')->value('id');
            if (! $facultyId) {
                $row = ['name' => 'Fakultas Teknik dan Kejuruan'];
                if (Schema::hasColumn('faculties', 'code')) $row['code'] = 'FTK';
                if (Schema::hasColumn('faculties', 'is_active')) $row['is_active'] = true;
                if (Schema::hasColumn('faculties', 'skp_target')) $row['skp_target'] = 100;
                if (Schema::hasColumn('faculties', 'created_at')) $row['created_at'] = now();
                if (Schema::hasColumn('faculties', 'updated_at')) $row['updated_at'] = now();
                $facultyId = DB::table('faculties')->insertGetId($row);
            }
        }

        if (Schema::hasTable('departments') && $facultyId) {
            $departmentId = DB::table('departments')->where('faculty_id', $facultyId)->value('id')
                ?? DB::table('departments')->value('id');
            if (! $departmentId) {
                $row = ['faculty_id' => $facultyId, 'name' => 'Teknik Informatika'];
                if (Schema::hasColumn('departments', 'code')) $row['code'] = 'TI';
                if (Schema::hasColumn('departments', 'is_active')) $row['is_active'] = true;
                if (Schema::hasColumn('departments', 'created_at')) $row['created_at'] = now();
                if (Schema::hasColumn('departments', 'updated_at')) $row['updated_at'] = now();
                $departmentId = DB::table('departments')->insertGetId($row);
            }
        }

        if (Schema::hasTable('study_programs') && $departmentId) {
            $studyProgramId = DB::table('study_programs')->where('department_id', $departmentId)->value('id')
                ?? DB::table('study_programs')->value('id');
            if (! $studyProgramId) {
                $row = ['department_id' => $departmentId, 'name' => 'Ilmu Komputer'];
                if (Schema::hasColumn('study_programs', 'code')) $row['code'] = 'ILKOM';
                if (Schema::hasColumn('study_programs', 'degree_level')) $row['degree_level'] = 'S1';
                if (Schema::hasColumn('study_programs', 'is_active')) $row['is_active'] = true;
                if (Schema::hasColumn('study_programs', 'created_at')) $row['created_at'] = now();
                if (Schema::hasColumn('study_programs', 'updated_at')) $row['updated_at'] = now();
                $studyProgramId = DB::table('study_programs')->insertGetId($row);
            }
        }

        // 3. Buat student_profiles DULU (wajib ada sebelum assign role student)
        if (Schema::hasTable('student_profiles')) {
            $existingProfile = DB::table('student_profiles')->where('user_id', $user->id)->first();
            $profileData = [];

            if (Schema::hasColumn('student_profiles', 'nim')) {
                $nimTaken = DB::table('student_profiles')
                    ->where('nim', $nim)
                    ->where('user_id', '!=', $user->id)
                    ->exists();
                $profileData['nim'] = $nimTaken ? ('2415' . rand(100000, 999999)) : $nim;
            }
            if (Schema::hasColumn('student_profiles', 'faculty_id') && $facultyId) {
                $profileData['faculty_id'] = $facultyId;
            }
            if (Schema::hasColumn('student_profiles', 'department_id') && $departmentId) {
                $profileData['department_id'] = $departmentId;
            }
            if (Schema::hasColumn('student_profiles', 'study_program_id') && $studyProgramId) {
                $profileData['study_program_id'] = $studyProgramId;
            }
            if (Schema::hasColumn('student_profiles', 'verification_status')) {
                $profileData['verification_status'] = 'verified';
            }
            if (Schema::hasColumn('student_profiles', 'status')) {
                $profileData['status'] = 'verified';
            }
            if (Schema::hasColumn('student_profiles', 'requested_at')) {
                $profileData['requested_at'] = now();
            }
            if (Schema::hasColumn('student_profiles', 'verified_at')) {
                $profileData['verified_at'] = now();
            }
            if (Schema::hasColumn('student_profiles', 'verified_by')) {
                $profileData['verified_by'] = $superAdmin->id;
            }
            if (Schema::hasColumn('student_profiles', 'updated_at')) {
                $profileData['updated_at'] = now();
            }

            if ($existingProfile) {
                DB::table('student_profiles')->where('user_id', $user->id)->update($profileData);
            } else {
                $profileData['user_id'] = $user->id;
                if (Schema::hasColumn('student_profiles', 'created_at')) {
                    $profileData['created_at'] = now();
                }
                DB::table('student_profiles')->insert($profileData);
            }
        }

        // 4. Refresh user lalu berikan peran student
        $user->refresh();

        $studentRole = DB::table('roles')->where('slug', 'student')->first();
        $hasStudentRole = $studentRole && DB::table('user_roles')
            ->where('user_id', $user->id)
            ->where('role_id', $studentRole->id)
            ->when(Schema::hasColumn('user_roles', 'revoked_at'), fn ($q) => $q->whereNull('revoked_at'))
            ->exists();

        if (! $hasStudentRole) {
            app(RoleAssignmentService::class)->assign($user, 'student', null, $superAdmin);
        }

        $this->command?->info('Akun mahasiswa siap digunakan:');
        $this->command?->line("Email    : {$email}");
        $this->command?->line("Password : {$password}");
        $this->command?->line("NIM      : {$nim}");
    }
}