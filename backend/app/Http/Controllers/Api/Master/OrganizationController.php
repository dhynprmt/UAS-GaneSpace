<?php

namespace App\Http\Controllers\Api\Master;

use App\Http\Controllers\Controller;
use App\Http\Requests\Organizations\StoreOrganizationRequest;
use App\Http\Requests\Organizations\UpdateOrganizationRequest;
use App\Http\Resources\OrganizationResource;
use App\Models\Organization;
use App\Models\User;
use App\Services\AuditRecorder;
use App\Services\OrganizationService;
use App\Services\RoleAssignmentService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;

class OrganizationController extends Controller
{
    public function __construct(private readonly OrganizationService $organizations)
    {
    }

    private function fetchOrganizationAdmins(array $orgIds): array
    {
        if (empty($orgIds)) {
            return [];
        }

        $nameCol = Schema::hasColumn('users', 'name')
            ? 'users.name'
            : (Schema::hasColumn('users', 'full_name') ? 'users.full_name' : 'users.email');
        $hasEncryptedCol = Schema::hasColumn('users', 'managed_password_encrypted');

        $query = DB::table('user_roles')
            ->join('roles', 'roles.id', '=', 'user_roles.role_id')
            ->join('users', 'users.id', '=', 'user_roles.user_id')
            ->where('roles.slug', 'event_admin')
            ->whereIn('user_roles.organization_id', $orgIds)
            ->when(Schema::hasColumn('users', 'deleted_at'), fn ($q) => $q->whereNull('users.deleted_at'))
            ->when(Schema::hasColumn('user_roles', 'revoked_at'), fn ($q) => $q->whereNull('user_roles.revoked_at'))
            ->select(
                'user_roles.organization_id',
                'users.id as user_id',
                DB::raw("{$nameCol} as name"),
                'users.email',
                'users.account_status'
            )
            ->orderBy('users.id');

        if ($hasEncryptedCol) {
            $query->addSelect('users.managed_password_encrypted');
        }

        $grouped = [];
        $seen = [];

        foreach ($query->get() as $row) {
            $orgId = (int) $row->organization_id;
            $userId = (int) $row->user_id;
            $dedupeKey = "{$orgId}:{$userId}";
            if (isset($seen[$dedupeKey])) {
                continue;
            }
            $seen[$dedupeKey] = true;

            $plainPassword = null;
            if ($hasEncryptedCol && ! empty($row->managed_password_encrypted)) {
                try {
                    $plainPassword = Crypt::decryptString((string) $row->managed_password_encrypted);
                } catch (\Throwable) {
                    $plainPassword = null;
                }
            }

            $grouped[$orgId][] = [
                'id' => $userId,
                'name' => (string) $row->name,
                'email' => (string) $row->email,
                'account_status' => (string) ($row->account_status ?? 'active'),
                'password_plain' => $plainPassword,
            ];
        }

        return $grouped;
    }

    public function index(Request $request)
    {
        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:120'],
            'is_active' => ['nullable', 'boolean'],
            'organization_type' => ['nullable', 'string', 'max:40'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $query = Organization::query()->with(['parent', 'faculty'])
            ->when(isset($filters['is_active']), fn ($q) => $q->where('is_active', $filters['is_active']))
            ->when($filters['organization_type'] ?? null, fn ($q, $type) => $q->where('organization_type', $type));

        if (! empty($filters['q'])) {
            $term = '%' . addcslashes($filters['q'], '%_') . '%';
            $query->where('name', 'like', $term);
        }

        $paginator = $query->orderBy('name')->paginate($filters['per_page'] ?? 20)->withQueryString();
        $payload = OrganizationResource::collection($paginator)->response()->getData(true);
        $orgIds = $paginator->getCollection()->pluck('id')->all();
        $adminsByOrg = $this->fetchOrganizationAdmins($orgIds);

        if (! empty($payload['data']) && is_array($payload['data'])) {
            foreach ($payload['data'] as &$row) {
                $orgId = (int) ($row['id'] ?? 0);
                $row['admin_accounts'] = $adminsByOrg[$orgId] ?? [];
            }
            unset($row);
        }

        return response()->json($payload);
    }

    public function store(StoreOrganizationRequest $request, RoleAssignmentService $roles)
    {
        $data = $request->validated();
        if (! empty($data['parent_id'])) {
            abort_unless(Organization::whereKey($data['parent_id'])->where('is_active', true)->exists(), 422,
                'The selected parent organization is inactive.');
        }

        $createAdmin = $request->boolean('create_admin_account');
        $adminData = [];

        if ($createAdmin) {
            $adminData = $request->validate([
                'admin_name' => ['required', 'string', 'max:160'],
                'admin_email' => ['required', 'email', 'max:254', 'unique:users,email'],
                'admin_password' => ['required', 'string', 'min:8', 'max:72'],
            ], [
                'admin_name.required' => 'Nama pengurus Event Admin wajib diisi.',
                'admin_email.required' => 'Email login Event Admin wajib diisi.',
                'admin_email.email' => 'Format email login Event Admin tidak valid.',
                'admin_email.unique' => 'Email login tersebut sudah terdaftar di sistem.',
                'admin_password.required' => 'Password login Event Admin wajib diisi.',
                'admin_password.min' => 'Password login minimal 8 karakter.',
            ]);
        }

        $organization = DB::transaction(function () use ($data, $createAdmin, $adminData, $request, $roles) {
            $organization = $this->organizations->create($data, $request->user(), $request);

            if ($createAdmin) {
                $userPayload = [
                    'email' => strtolower(trim($adminData['admin_email'])),
                    'password' => Hash::make($adminData['admin_password']),
                ];

                if (Schema::hasColumn('users', 'managed_password_encrypted')) {
                    $userPayload['managed_password_encrypted'] = Crypt::encryptString($adminData['admin_password']);
                }
                if (Schema::hasColumn('users', 'name')) {
                    $userPayload['name'] = trim($adminData['admin_name']);
                }
                if (Schema::hasColumn('users', 'full_name')) {
                    $userPayload['full_name'] = trim($adminData['admin_name']);
                }
                if (Schema::hasColumn('users', 'email_verified_at')) {
                    $userPayload['email_verified_at'] = now();
                }
                if (Schema::hasColumn('users', 'account_status')) {
                    $userPayload['account_status'] = 'active';
                }

                $adminUser = new User();
                $adminUser->forceFill($userPayload);
                $adminUser->save();

                $roles->assign($adminUser, 'event_admin', $organization->id, $request->user());
            }

            return $organization;
        }, 3);

        return (new OrganizationResource($organization))->response()->setStatusCode(201);
    }

    public function storeAdminAccount(
        Request $request,
        Organization $organization,
        RoleAssignmentService $roles,
        AuditRecorder $audit
    ): JsonResponse {
        abort_unless($request->user()->isSuperAdmin(), 403, 'Hanya Super Admin (UPA TIK) yang dapat membuat akun Event Admin.');

        // Kunci aturan: 1 Organisasi = 1 Akun Event Admin
        $alreadyHasAdmin = DB::table('user_roles')
            ->join('roles', 'roles.id', '=', 'user_roles.role_id')
            ->join('users', 'users.id', '=', 'user_roles.user_id')
            ->where('user_roles.organization_id', $organization->id)
            ->where('roles.slug', 'event_admin')
            ->when(Schema::hasColumn('users', 'deleted_at'), fn ($q) => $q->whereNull('users.deleted_at'))
            ->when(Schema::hasColumn('user_roles', 'revoked_at'), fn ($q) => $q->whereNull('user_roles.revoked_at'))
            ->exists();

        if ($alreadyHasAdmin) {
            return response()->json([
                'message' => 'Organisasi ini sudah memiliki akun Event Admin. Gunakan tombol Edit untuk mengubah email/password atau hapus akun lama terlebih dahulu.',
            ], 422);
        }

        $data = $request->validate([
            'admin_name' => ['required', 'string', 'max:160'],
            'admin_email' => ['required', 'email', 'max:254', 'unique:users,email'],
            'admin_password' => ['required', 'string', 'min:8', 'max:72'],
        ], [
            'admin_name.required' => 'Nama pengurus Event Admin wajib diisi.',
            'admin_email.required' => 'Email login Event Admin wajib diisi.',
            'admin_email.email' => 'Format email login tidak valid.',
            'admin_email.unique' => 'Email login tersebut sudah terdaftar di sistem.',
            'admin_password.required' => 'Password login wajib diisi.',
            'admin_password.min' => 'Password login minimal 8 karakter.',
        ]);

        $adminUser = DB::transaction(function () use ($data, $organization, $request, $roles, $audit) {
            $userPayload = [
                'email' => strtolower(trim($data['admin_email'])),
                'password' => Hash::make($data['admin_password']),
            ];

            if (Schema::hasColumn('users', 'managed_password_encrypted')) {
                $userPayload['managed_password_encrypted'] = Crypt::encryptString($data['admin_password']);
            }
            if (Schema::hasColumn('users', 'name')) {
                $userPayload['name'] = trim($data['admin_name']);
            }
            if (Schema::hasColumn('users', 'full_name')) {
                $userPayload['full_name'] = trim($data['admin_name']);
            }
            if (Schema::hasColumn('users', 'email_verified_at')) {
                $userPayload['email_verified_at'] = now();
            }
            if (Schema::hasColumn('users', 'account_status')) {
                $userPayload['account_status'] = 'active';
            }

            $user = new User();
            $user->forceFill($userPayload);
            $user->save();

            $roles->assign($user, 'event_admin', $organization->id, $request->user());

            $audit->record(
                $request->user(),
                $request,
                'organization.admin.created',
                User::class,
                $user->id,
                [],
                ['email' => $user->email, 'organization_id' => $organization->id],
                $organization->id
            );

            return $user;
        }, 3);

        return response()->json([
            'message' => 'Akun Event Admin berhasil ditambahkan.',
            'data' => [
                'id' => $adminUser->id,
                'name' => $adminUser->name ?? $data['admin_name'],
                'email' => $adminUser->email,
                'password_plain' => $data['admin_password'],
            ],
        ], 201);
    }

    public function updateAdminPassword(
        Request $request,
        Organization $organization,
        User $user,
        AuditRecorder $audit
    ): JsonResponse {
        abort_unless($request->user()->isSuperAdmin(), 403, 'Hanya Super Admin (UPA TIK) yang dapat mengubah kredensial Event Admin.');

        $validated = $request->validate([
            'email' => ['sometimes', 'required', 'email', 'max:254', Rule::unique('users', 'email')->ignore($user->id)],
            'password' => ['nullable', 'string', 'min:8', 'max:72'],
        ], [
            'email.email' => 'Format email login tidak valid.',
            'email.unique' => 'Email tersebut sudah digunakan oleh akun lain.',
            'password.min' => 'Password baru minimal 8 karakter.',
            'password.max' => 'Password baru maksimal 72 karakter.',
        ]);

        $isAssignedEventAdmin = DB::table('user_roles')
            ->join('roles', 'roles.id', '=', 'user_roles.role_id')
            ->where('user_roles.user_id', $user->id)
            ->where('user_roles.organization_id', $organization->id)
            ->where('roles.slug', 'event_admin')
            ->when(Schema::hasColumn('user_roles', 'revoked_at'), fn ($q) => $q->whereNull('user_roles.revoked_at'))
            ->exists();

        if (! $isAssignedEventAdmin) {
            return response()->json([
                'message' => 'Akun tersebut bukan Event Admin aktif pada organisasi ini.',
            ], 404);
        }

        if ($user->isSuperAdmin()) {
            return response()->json([
                'message' => 'Kredensial Super Admin tidak dapat diubah melalui menu ini.',
            ], 403);
        }

        $newEmail = isset($validated['email']) ? strtolower(trim($validated['email'])) : $user->email;
        $emailChanged = $newEmail !== strtolower((string) $user->email);
        $newPassword = isset($validated['password']) && $validated['password'] !== '' ? $validated['password'] : null;

        if (! $emailChanged && $newPassword === null) {
            return response()->json([
                'message' => 'Masukkan email baru atau password baru (minimal 8 karakter).',
            ], 422);
        }

        $oldEmail = $user->email;

        DB::transaction(function () use ($user, $newEmail, $emailChanged, $newPassword, $oldEmail, $organization, $request, $audit) {
            $updates = [];

            if ($emailChanged) {
                $updates['email'] = $newEmail;
                if (Schema::hasColumn('users', 'email_verified_at')) {
                    $updates['email_verified_at'] = now();
                }
            }

            if ($newPassword !== null) {
                $updates['password'] = Hash::make($newPassword);
                if (Schema::hasColumn('users', 'managed_password_encrypted')) {
                    $updates['managed_password_encrypted'] = Crypt::encryptString($newPassword);
                }
            }

            $user->forceFill($updates)->save();

            try {
                if (Schema::hasTable('sessions')) {
                    DB::table('sessions')->where('user_id', $user->id)->delete();
                }
                if (Schema::hasTable('personal_access_tokens')) {
                    DB::table('personal_access_tokens')->where('tokenable_id', $user->id)->delete();
                }
            } catch (\Throwable) {
            }

            $audit->record(
                $request->user(),
                $request,
                'organization.admin.credentials_updated',
                User::class,
                $user->id,
                ['email' => $oldEmail],
                [
                    'email' => $user->email,
                    'organization_id' => $organization->id,
                    'password_changed' => $newPassword !== null,
                ],
                $organization->id
            );
        }, 3);

        return response()->json([
            'message' => 'Kredensial Event Admin berhasil diperbarui.',
            'data' => [
                'id' => $user->id,
                'email' => $user->email,
                'password_plain' => $newPassword,
            ],
        ]);
    }

    public function destroyAdminAccount(
        Request $request,
        Organization $organization,
        User $user,
        AuditRecorder $audit
    ): JsonResponse {
        abort_unless($request->user()->isSuperAdmin(), 403, 'Hanya Super Admin (UPA TIK) yang dapat menghapus akun Event Admin.');

        if ($user->id === $request->user()->id || $user->isSuperAdmin()) {
            return response()->json([
                'message' => 'Akun Super Admin tidak dapat dihapus melalui menu ini.',
            ], 403);
        }

        $isAssignedEventAdmin = DB::table('user_roles')
            ->join('roles', 'roles.id', '=', 'user_roles.role_id')
            ->where('user_roles.user_id', $user->id)
            ->where('user_roles.organization_id', $organization->id)
            ->where('roles.slug', 'event_admin')
            ->exists();

        if (! $isAssignedEventAdmin) {
            return response()->json([
                'message' => 'Akun Event Admin tersebut tidak ditemukan pada organisasi ini.',
            ], 404);
        }

        $deletedEmail = $user->email;

        DB::transaction(function () use ($organization, $user, $deletedEmail, $request, $audit) {
            $eventAdminRoleIds = DB::table('roles')->where('slug', 'event_admin')->pluck('id');

            DB::table('user_roles')
                ->where('user_id', $user->id)
                ->where('organization_id', $organization->id)
                ->whereIn('role_id', $eventAdminRoleIds)
                ->delete();

            $audit->record(
                $request->user(),
                $request,
                'organization.admin.deleted',
                User::class,
                $user->id,
                ['email' => $deletedEmail, 'organization_id' => $organization->id],
                ['deleted' => true],
                $organization->id
            );
        }, 3);

        $this->cleanupOrphanAdminAccounts([$user->id], (int) $request->user()->id);

        return response()->json([
            'message' => "Akun {$deletedEmail} berhasil dihapus dari {$organization->name}.",
        ]);
    }

    public function show(Organization $organization)
    {
        return new OrganizationResource($organization->load(['parent', 'faculty']));
    }

    public function update(UpdateOrganizationRequest $request, Organization $organization)
    {
        $data = $request->validated();

        if (array_key_exists('parent_id', $data) && $data['parent_id'] !== null) {
            abort_unless(Organization::whereKey($data['parent_id'])->where('is_active', true)->exists(), 422,
                'The selected parent organization is inactive.');
        }

        return new OrganizationResource($this->organizations->update($organization, $data, $request->user(), $request));
    }

    public function destroy(Request $request, Organization $organization, AuditRecorder $audit)
    {
        Gate::authorize('delete', $organization);

        $eventCount = DB::table('events')
            ->where('organization_id', $organization->id)
            ->count();

        if ($eventCount > 0) {
            return response()->json([
                'message' => "Organisasi tidak dapat dihapus karena masih memiliki {$eventCount} event. Hapus event terkait terlebih dahulu.",
            ], 409);
        }

        $deleteOrphanAdmins = $request->boolean('delete_orphan_admins', true);
        $orgSnapshot = [
            'id' => $organization->id,
            'name' => $organization->name,
            'slug' => $organization->slug,
        ];

        $linkedUserIds = DB::table('user_roles')
            ->where('organization_id', $organization->id)
            ->pluck('user_id')
            ->unique()
            ->values()
            ->all();

        DB::transaction(function () use ($organization, $orgSnapshot, $request, $audit) {
            Organization::query()
                ->where('parent_id', $organization->id)
                ->update(['parent_id' => null]);

            if (Schema::hasTable('audit_logs') && Schema::hasColumn('audit_logs', 'organization_id')) {
                DB::table('audit_logs')
                    ->where('organization_id', $organization->id)
                    ->update(['organization_id' => null]);
            }

            DB::table('user_roles')
                ->where('organization_id', $organization->id)
                ->delete();

            $organization->delete();

            $audit->record(
                $request->user(),
                $request,
                'organization.deleted',
                Organization::class,
                $orgSnapshot['id'],
                $orgSnapshot,
                ['deleted' => true],
                null
            );
        }, 3);

        $deletedAdmins = 0;
        if ($deleteOrphanAdmins && ! empty($linkedUserIds)) {
            $deletedAdmins = $this->cleanupOrphanAdminAccounts($linkedUserIds, (int) $request->user()->id);
        }

        $message = $deletedAdmins > 0
            ? "Organisasi berhasil dihapus beserta {$deletedAdmins} akun admin khusus organisasi ini."
            : 'Organisasi berhasil dihapus.';

        return response()->json([
            'message' => $message,
            'deleted_admin_accounts' => $deletedAdmins,
        ]);
    }

    private function cleanupOrphanAdminAccounts(array $userIds, int $actorUserId): int
    {
        $deletedCount = 0;

        foreach ($userIds as $userId) {
            $uid = (int) $userId;
            if ($uid === $actorUserId) {
                continue;
            }

            if (Schema::hasTable('student_profiles') && DB::table('student_profiles')->where('user_id', $uid)->exists()) {
                continue;
            }

            $remainingActiveRoles = DB::table('user_roles')
                ->where('user_id', $uid)
                ->when(Schema::hasColumn('user_roles', 'revoked_at'), fn ($q) => $q->whereNull('revoked_at'))
                ->exists();

            if ($remainingActiveRoles) {
                continue;
            }

            try {
                if (Schema::hasTable('sessions')) {
                    DB::table('sessions')->where('user_id', $uid)->delete();
                }
                if (Schema::hasTable('personal_access_tokens')) {
                    DB::table('personal_access_tokens')->where('tokenable_id', $uid)->delete();
                }
                if (Schema::hasTable('notifications')) {
                    DB::table('notifications')->where('notifiable_id', $uid)->delete();
                }

                DB::table('user_roles')->where('user_id', $uid)->delete();

                if (Schema::hasTable('audit_logs') && Schema::hasColumn('audit_logs', 'actor_user_id')) {
                    try {
                        DB::table('audit_logs')->where('actor_user_id', $uid)->update(['actor_user_id' => null]);
                    } catch (\Throwable) {
                    }
                }

                User::withTrashed()->whereKey($uid)->forceDelete();
                $deletedCount++;
            } catch (\Throwable $e) {
                Log::warning('Orphan admin account deactivated instead of hard-deleted', [
                    'user_id' => $uid,
                    'error' => $e->getMessage(),
                ]);

                if (Schema::hasColumn('users', 'account_status')) {
                    DB::table('users')->where('id', $uid)->update(['account_status' => 'inactive']);
                }
                User::query()->whereKey($uid)->delete();
            }
        }

        return $deletedCount;
    }
}