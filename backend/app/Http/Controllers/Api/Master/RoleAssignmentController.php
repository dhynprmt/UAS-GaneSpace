<?php

namespace App\Http\Controllers\Api\Master;

use App\Http\Controllers\Controller;
use App\Models\Faculty;
use App\Models\Organization;
use App\Models\User;
use App\Models\UserRole;
use App\Services\AuditRecorder;
use App\Services\RoleAssignmentService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class RoleAssignmentController extends Controller
{
    private function resolveFacultyOrgType(): string
    {
        // Kolom organization_type didefinisikan sebagai VARCHAR(40),
        // sehingga nilai fakultas menggunakan nilai standar lintas database.
        return 'faculty';
    }

    private function resolveFacultyOrganization(int $facultyId): Organization
    {
        $faculty = Faculty::query()->findOrFail($facultyId);

        // 1. Cari organisasi fakultas yang sudah ada berdasarkan faculty_id (bukan BEM/HMJ/UKM/DPM)
        $existing = Organization::query()
            ->where('faculty_id', $faculty->id)
            ->where(function ($q) use ($faculty) {
                $q->whereRaw('LOWER(name) = ?', [strtolower($faculty->name)])
                    ->orWhere('organization_type', 'faculty')
                    ->orWhere('slug', 'like', 'fakultas-%');
            })
            ->whereRaw('LOWER(name) NOT LIKE ?', ['bem %'])
            ->whereRaw('LOWER(name) NOT LIKE ?', ['hmj %'])
            ->whereRaw('LOWER(name) NOT LIKE ?', ['ukm %'])
            ->whereRaw('LOWER(name) NOT LIKE ?', ['dpm %'])
            ->whereRaw('LOWER(name) NOT LIKE ?', ['mpm %'])
            ->first();

        if (! $existing) {
            // 2. Cocokkan nama persis fakultas jika sebelumnya faculty_id masih NULL
            $existing = Organization::query()
                ->whereRaw('LOWER(name) = ?', [strtolower($faculty->name)])
                ->first();
        }

        if ($existing) {
            $updates = [];
            if ((int) $existing->faculty_id !== (int) $faculty->id) {
                $updates['faculty_id'] = $faculty->id;
            }
            if (! $existing->is_active) {
                $updates['is_active'] = true;
            }
            if (! empty($updates)) {
                $existing->forceFill($updates)->save();
            }
            return $existing;
        }

        // 3. Buat unit organisasi khusus Fakultas secara otomatis
        $baseSlug = Str::slug($faculty->name) ?: ('fakultas-' . $faculty->id);
        $slug = $baseSlug;
        $counter = 2;
        while (Organization::query()->where('slug', $slug)->exists()) {
            $slug = "{$baseSlug}-{$counter}";
            $counter++;
        }

        return Organization::create([
            'faculty_id' => $faculty->id,
            'name' => $faculty->name,
            'slug' => $slug,
            'organization_type' => $this->resolveFacultyOrgType(),
            'is_active' => true,
        ]);
    }

    public function users(): JsonResponse
    {
        $nameCol = Schema::hasColumn('users', 'name') ? 'users.name' : 'users.full_name';

        $studentRoleIds = DB::table('user_roles')
            ->join('roles', 'roles.id', '=', 'user_roles.role_id')
            ->where('roles.slug', 'student')
            ->when(Schema::hasColumn('user_roles', 'revoked_at'), fn ($q) => $q->whereNull('user_roles.revoked_at'))
            ->pluck('user_roles.user_id')
            ->all();

        $superAdminIds = DB::table('user_roles')
            ->join('roles', 'roles.id', '=', 'user_roles.role_id')
            ->where('roles.slug', 'super_admin')
            ->when(Schema::hasColumn('user_roles', 'revoked_at'), fn ($q) => $q->whereNull('user_roles.revoked_at'))
            ->pluck('user_roles.user_id')
            ->all();

        $studentProfileIds = Schema::hasTable('student_profiles')
            ? DB::table('student_profiles')->pluck('user_id')->all()
            : [];

        $studentIdSet = array_flip(array_merge($studentRoleIds, $studentProfileIds));
        $superAdminIdSet = array_flip($superAdminIds);

        $query = DB::table('users')
            ->select(
                'users.id',
                DB::raw("{$nameCol} as name"),
                'users.email',
                'users.account_status',
                'users.created_at'
            )
            ->orderBy($nameCol);

        if (Schema::hasTable('student_profiles') && Schema::hasColumn('student_profiles', 'nim')) {
            $query->leftJoin('student_profiles', 'student_profiles.user_id', '=', 'users.id')
                ->addSelect('student_profiles.nim');
        }

        $rows = $query->get()->map(function ($row) use ($studentIdSet, $superAdminIdSet) {
            $row->is_student = isset($studentIdSet[$row->id]);
            $row->is_super_admin = isset($superAdminIdSet[$row->id]);
            return $row;
        });

        return response()->json([
            'data' => $rows,
        ]);
    }

    public function index(): JsonResponse
    {
        $nameCol = Schema::hasColumn('users', 'name') ? 'users.name' : 'users.full_name';

        $query = DB::table('user_roles')
            ->join('users', 'users.id', '=', 'user_roles.user_id')
            ->join('roles', 'roles.id', '=', 'user_roles.role_id')
            ->leftJoin('organizations', 'organizations.id', '=', 'user_roles.organization_id')
            ->leftJoin('faculties', 'faculties.id', '=', 'organizations.faculty_id')
            ->select(
                'user_roles.id',
                'user_roles.user_id',
                DB::raw("{$nameCol} as user_name"),
                'users.email as user_email',
                'roles.slug as role_slug',
                'roles.name as role_name',
                'user_roles.organization_id',
                'organizations.name as organization_name',
                'organizations.faculty_id',
                'faculties.name as faculty_name'
            )
            ->orderByDesc('user_roles.id');

        if (Schema::hasColumn('user_roles', 'revoked_at')) {
            $query->whereNull('user_roles.revoked_at');
        }
        if (Schema::hasColumn('user_roles', 'deleted_at')) {
            $query->whereNull('user_roles.deleted_at');
        }
        if (Schema::hasColumn('user_roles', 'is_active')) {
            $query->where('user_roles.is_active', true);
        }

        return response()->json([
            'data' => $query->get(),
        ]);
    }

    public function storeStaffAccount(Request $request, RoleAssignmentService $roles, AuditRecorder $audit): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:160'],
            'email' => ['required', 'email', 'max:254', 'unique:users,email'],
            'password' => ['required', 'string', 'min:8', 'max:72'],
            'faculty_id' => ['required_without:organization_id', 'nullable', 'integer', Rule::exists('faculties', 'id')->where('is_active', true)],
            'organization_id' => ['required_without:faculty_id', 'nullable', 'integer', Rule::exists('organizations', 'id')->where('is_active', true)],
        ], [
            'name.required' => 'Nama Dosen / Staff wajib diisi.',
            'email.required' => 'Email login wajib diisi.',
            'email.unique' => 'Email tersebut sudah terdaftar di sistem.',
            'password.min' => 'Password minimal 8 karakter.',
            'faculty_id.required_without' => 'Fakultas wajib dipilih dari Direktori Kampus.',
        ]);

        $result = DB::transaction(function () use ($data, $request, $roles, $audit) {
            $organizationId = ! empty($data['faculty_id'])
                ? $this->resolveFacultyOrganization((int) $data['faculty_id'])->id
                : (int) $data['organization_id'];

            $payload = [
                'email' => strtolower(trim($data['email'])),
                'password' => Hash::make($data['password']),
                'email_verified_at' => now('UTC'),
                'account_status' => 'active',
            ];

            if (Schema::hasColumn('users', 'name')) {
                $payload['name'] = trim($data['name']);
            }
            if (Schema::hasColumn('users', 'full_name')) {
                $payload['full_name'] = trim($data['name']);
            }

            $user = new User();
            $user->forceFill($payload);
            $user->save();

            $assignment = $roles->assign($user, 'lecturer', $organizationId, $request->user());

            $audit->record(
                $request->user(),
                $request,
                'user.lecturer.create',
                UserRole::class,
                $assignment->id,
                [],
                [
                    'user_id' => $user->id,
                    'email' => $user->email,
                    'role' => 'lecturer',
                    'faculty_id' => $data['faculty_id'] ?? null,
                    'organization_id' => $assignment->organization_id,
                ],
                $assignment->organization_id
            );

            return ['user' => $user, 'assignment' => $assignment];
        }, 3);

        return response()->json([
            'message' => 'Akun Dosen / Staff berhasil dibuat.',
            'data' => [
                'user_id' => $result['user']->id,
                'name' => $result['user']->name,
                'email' => $result['user']->email,
                'assignment_id' => $result['assignment']->id,
            ],
        ], 201);
    }

    public function store(Request $request, RoleAssignmentService $roles, AuditRecorder $audit): JsonResponse
    {
        $data = $request->validate([
            'user_id' => ['required', 'integer', 'exists:users,id'],
            'role_slug' => ['required', 'string', Rule::in(['event_admin', 'lecturer', 'super_admin'])],
            'faculty_id' => ['nullable', 'integer', Rule::exists('faculties', 'id')->where('is_active', true)],
            'organization_id' => ['nullable', 'integer', Rule::exists('organizations', 'id')->where('is_active', true)],
        ]);

        if ($data['role_slug'] === 'lecturer' && empty($data['faculty_id']) && empty($data['organization_id'])) {
            return response()->json(['message' => 'Pilih Fakultas untuk penugasan Dosen / Staff Sempro.'], 422);
        }
        if ($data['role_slug'] === 'event_admin' && empty($data['organization_id'])) {
            return response()->json(['message' => 'Pilih Organisasi Ormawa untuk Event Admin.'], 422);
        }

        $targetUser = User::findOrFail($data['user_id']);
        $isStudent = (Schema::hasTable('student_profiles') && DB::table('student_profiles')->where('user_id', $targetUser->id)->exists())
            || $targetUser->hasActiveRole('student');

        if ($isStudent && in_array($data['role_slug'], ['event_admin', 'lecturer'], true)) {
            return response()->json(['message' => 'Akun Mahasiswa tidak dapat diberi peran pengelola.'], 422);
        }

        $assignment = DB::transaction(function () use ($request, $roles, $audit, $data, $targetUser) {
            $organizationId = $data['organization_id'] ?? null;

            if ($data['role_slug'] === 'lecturer' && ! empty($data['faculty_id'])) {
                $organizationId = $this->resolveFacultyOrganization((int) $data['faculty_id'])->id;
            }

            $assignment = $roles->assign(
                $targetUser,
                $data['role_slug'],
                $organizationId ? (int) $organizationId : null,
                $request->user()
            );

            $audit->record(
                $request->user(),
                $request,
                'user.role.assign',
                UserRole::class,
                $assignment->id,
                [],
                [
                    'user_id' => $assignment->user_id,
                    'role' => $data['role_slug'],
                    'faculty_id' => $data['faculty_id'] ?? null,
                    'organization_id' => $assignment->organization_id,
                ],
                $assignment->organization_id
            );

            return $assignment;
        }, 3);

        return response()->json([
            'message' => 'Role assigned.',
            'data' => [
                'id' => $assignment->id,
                'user_id' => $assignment->user_id,
                'role' => $data['role_slug'],
                'organization_id' => $assignment->organization_id,
            ],
        ], 201);
    }

    public function destroy(Request $request, UserRole $userRole, RoleAssignmentService $roles, AuditRecorder $audit): JsonResponse
    {
        $userRole->load('role');
        DB::transaction(function () use ($roles, $userRole, $request, $audit) {
            $roles->revoke($userRole, $request->user());
            $audit->record(
                $request->user(),
                $request,
                'user.role.revoke',
                UserRole::class,
                $userRole->id,
                ['user_id' => $userRole->user_id, 'role' => $userRole->role->slug, 'organization_id' => $userRole->organization_id],
                ['revoked' => true],
                $userRole->organization_id
            );
        }, 3);

        return response()->json(['message' => 'Role revoked.']);
    }
}