<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Event;
use App\Models\Organization;
use App\Models\SemproAttendance;
use App\Models\User;
use App\Notifications\GaneSpaceNotice;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

class SemproAttendanceController extends Controller
{
    private const MAX_PROOFS = 2;
    private const MAX_SUBMISSIONS = 3;

    private function toUtcIso(?string $value): ?string
    {
        if (empty($value)) {
            return null;
        }

        return Carbon::parse($value, 'UTC')->toIso8601String();
    }

    private function hasEventStarted(?string $startAt): bool
    {
        if (empty($startAt)) {
            return false;
        }

        return now('UTC')->gte(Carbon::parse($startAt, 'UTC'));
    }

    public function organizations(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user->isSuperAdmin() && ! $user->hasActiveRole('lecturer')) {
            abort(403, 'Akses Dosen / Staff diperlukan.');
        }

        if ($user->isSuperAdmin()) {
            $orgs = Organization::query()->where('is_active', true)->orderBy('name')->get(['id', 'name', 'slug', 'organization_type']);
            return response()->json(['data' => $orgs]);
        }

        $orgIds = $user->roleAssignments()
            ->whereNull('revoked_at')
            ->whereHas('role', fn ($q) => $q->where('slug', 'lecturer'))
            ->whereHas('organization', fn ($q) => $q->where('is_active', true))
            ->pluck('organization_id');

        $orgs = Organization::query()
            ->whereIn('id', $orgIds)
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['id', 'name', 'slug', 'organization_type']);

        return response()->json(['data' => $orgs]);
    }

    public function studentSummary(Request $request): JsonResponse
    {
        $user = $request->user();
        $target = $this->resolveSemproTarget($user->id);

        $registrations = DB::table('registrations')
            ->join('events', 'events.id', '=', 'registrations.event_id')
            ->leftJoin('event_types', 'event_types.id', '=', 'events.event_type_id')
            ->leftJoin('organizations', 'organizations.id', '=', 'events.organization_id')
            ->where('registrations.student_user_id', $user->id)
            ->where('registrations.status', 'active')
            ->where(function ($q) {
                $q->where('event_types.slug', 'like', '%sempro%')
                    ->orWhere('event_types.slug', 'like', '%seminar-proposal%')
                    ->orWhere('event_types.slug', 'like', '%proposal-seminar%')
                    ->orWhere('event_types.name', 'like', '%seminar proposal%')
                    ->orWhere('event_types.name', 'like', '%proposal seminar%')
                    ->orWhere('events.title', 'like', '%sempro%')
                    ->orWhere('events.title', 'like', '%seminar proposal%');
            })
            ->select(
                'registrations.id as registration_id',
                'registrations.registration_code',
                'registrations.registered_at',
                'events.id as event_id',
                'events.title as event_title',
                'events.slug as event_slug',
                'events.start_at',
                'events.end_at',
                'organizations.name as organization_name'
            )
            ->orderByDesc('registrations.registered_at')
            ->get();

        $submissionsByReg = SemproAttendance::query()
            ->where('student_user_id', $user->id)
            ->get()
            ->keyBy('registration_id');

        foreach ($registrations as $reg) {
            if ($this->hasEventStarted($reg->start_at) && ! $submissionsByReg->has($reg->registration_id)) {
                $this->ensureReminderNotification($user, $reg);
            }
        }

        $items = $registrations->map(function ($reg) use ($submissionsByReg) {
            $sub = $submissionsByReg->get($reg->registration_id);
            $hasStarted = $this->hasEventStarted($reg->start_at);
            $proofUrls = $sub
                ? collect($sub->proof_paths ?? [])->map(fn ($p) => url(Storage::url($p)))->values()->all()
                : [];

            return [
                'submission_id' => $sub?->id,
                'registration_id' => $reg->registration_id,
                'registration_code' => $reg->registration_code,
                'event_id' => $reg->event_id,
                'event_title' => $reg->event_title,
                'event_slug' => $reg->event_slug,
                'organization_name' => $reg->organization_name,
                'start_at' => $this->toUtcIso($reg->start_at),
                'end_at' => $this->toUtcIso($reg->end_at),
                'is_event_started' => $hasStarted,
                'status' => $sub?->status ?? 'not_submitted',
                'watched_title' => $sub?->watched_title ?? '',
                'presenter_name' => $sub?->presenter_name ?? '',
                'summary_notes' => $sub?->summary_notes ?? '',
                'proof_urls' => $proofUrls,
                'submission_count' => (int) ($sub?->submission_count ?? 0),
                'max_submissions' => self::MAX_SUBMISSIONS,
                'can_submit' => $hasStarted && (! $sub || ($sub->status === 'rejected' && $sub->submission_count < self::MAX_SUBMISSIONS)),
                'rejection_reason' => $sub?->rejection_reason,
                'reviewed_at' => $sub?->reviewed_at,
            ];
        })->values();

        $approvedCount = SemproAttendance::query()
            ->where('student_user_id', $user->id)
            ->where('status', 'approved')
            ->count();

        $pendingCount = SemproAttendance::query()
            ->where('student_user_id', $user->id)
            ->where('status', 'pending')
            ->count();

        return response()->json([
            'data' => [
                'attended_count' => $approvedCount,
                'pending_count' => $pendingCount,
                'target_count' => $target,
                'progress_percent' => min(100, (int) round(($approvedCount / max(1, $target)) * 100)),
                'max_proofs' => self::MAX_PROOFS,
                'max_submissions' => self::MAX_SUBMISSIONS,
                'items' => $items,
            ],
        ]);
    }

    public function storeStudentSubmission(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'registration_id' => ['required', 'integer', 'exists:registrations,id'],
            'watched_title' => ['required', 'string', 'min:10', 'max:250'],
            'presenter_name' => ['required', 'string', 'min:3', 'max:160'],
            'summary_notes' => ['required', 'string', 'min:20', 'max:500'],
            'proofs' => ['required', 'array', 'min:1', 'max:' . self::MAX_PROOFS],
            'proofs.*' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:3072'],
        ], [
            'watched_title.required' => 'Judul Seminar Proposal yang ditonton wajib diisi.',
            'watched_title.min' => 'Judul Sempro minimal 10 karakter.',
            'presenter_name.required' => 'Nama penyaji / mahasiswa yang Sempro wajib diisi.',
            'summary_notes.required' => 'Ringkasan singkat materi wajib diisi sebagai bukti menyimak.',
            'summary_notes.min' => 'Ringkasan singkat minimal 20 karakter.',
            'proofs.required' => 'Unggah minimal 1 foto bukti kehadiran Sempro.',
            'proofs.max' => 'Maksimal 2 foto bukti kehadiran Sempro.',
            'proofs.*.mimes' => 'Format foto harus JPG, JPEG, PNG, atau WEBP.',
            'proofs.*.max' => 'Ukuran setiap foto maksimal 3 MB.',
        ]);

        $user = $request->user();

        $registration = DB::table('registrations')
            ->join('events', 'events.id', '=', 'registrations.event_id')
            ->where('registrations.id', $validated['registration_id'])
            ->where('registrations.student_user_id', $user->id)
            ->where('registrations.status', 'active')
            ->select('registrations.id', 'registrations.event_id', 'events.title', 'events.start_at')
            ->first();

        if (! $registration) {
            return response()->json(['message' => 'Booking Sempro aktif tidak ditemukan.'], 404);
        }

        if (! $this->hasEventStarted($registration->start_at)) {
            $openWita = Carbon::parse($registration->start_at, 'UTC')
                ->setTimezone('Asia/Makassar')
                ->format('d M Y, H:i') . ' WITA';

            return response()->json([
                'message' => "Upload bukti kehadiran Sempro baru dibuka saat kegiatan dimulai ({$openWita}).",
            ], 422);
        }

        $existing = SemproAttendance::query()->where('registration_id', $registration->id)->first();
        if ($existing) {
            if ($existing->status === 'approved') {
                return response()->json(['message' => 'Kehadiran Sempro ini sudah disetujui.'], 422);
            }
            if ($existing->status === 'pending') {
                return response()->json(['message' => 'Bukti Sempro sedang menunggu validasi Dosen / Staff Prodi.'], 422);
            }
            if ($existing->submission_count >= self::MAX_SUBMISSIONS) {
                return response()->json(['message' => 'Batas maksimal pengajuan ulang (3 kali) telah tercapai.'], 422);
            }
        }

        $paths = [];
        foreach ($request->file('proofs') as $file) {
            $paths[] = $file->store("sempro-proofs/{$registration->event_id}/{$user->id}", 'public');
        }

        if ($existing) {
            foreach ($existing->proof_paths ?? [] as $oldPath) {
                Storage::disk('public')->delete($oldPath);
            }
            $existing->update([
                'watched_title' => trim($validated['watched_title']),
                'presenter_name' => trim($validated['presenter_name']),
                'summary_notes' => trim($validated['summary_notes']),
                'proof_paths' => $paths,
                'status' => 'pending',
                'submission_count' => $existing->submission_count + 1,
                'reviewed_by' => null,
                'reviewed_at' => null,
                'rejection_reason' => null,
            ]);
            $record = $existing->fresh();
        } else {
            $record = SemproAttendance::create([
                'registration_id' => $registration->id,
                'event_id' => $registration->event_id,
                'student_user_id' => $user->id,
                'watched_title' => trim($validated['watched_title']),
                'presenter_name' => trim($validated['presenter_name']),
                'summary_notes' => trim($validated['summary_notes']),
                'proof_paths' => $paths,
                'status' => 'pending',
                'submission_count' => 1,
            ]);
        }

        return response()->json([
            'message' => 'Bukti kehadiran Sempro berhasil dikirim dan menunggu validasi Dosen / Staff Prodi.',
            'data' => $record,
        ], 201);
    }

    public function adminIndex(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user->isSuperAdmin() && ! $user->hasActiveRole('lecturer')) {
            abort(403, 'Akses khusus Dosen / Staff Prodi diperlukan.');
        }

        $filters = $request->validate([
            'status' => ['nullable', Rule::in(['all', 'pending', 'approved', 'rejected'])],
            'event_id' => ['nullable', 'integer', 'exists:events,id'],
        ]);

        $nameCol = Schema::hasColumn('users', 'name') ? 'users.name' : 'users.full_name';

        $query = DB::table('sempro_attendances')
            ->join('events', 'events.id', '=', 'sempro_attendances.event_id')
            ->join('organizations', 'organizations.id', '=', 'events.organization_id')
            ->join('users', 'users.id', '=', 'sempro_attendances.student_user_id')
            ->leftJoin('registrations', 'registrations.id', '=', 'sempro_attendances.registration_id')
            ->select(
                'sempro_attendances.*',
                'events.title as event_title',
                'events.organization_id',
                'organizations.name as organization_name',
                DB::raw("{$nameCol} as student_name"),
                'users.email as student_email',
                'registrations.registration_code'
            )
            ->orderByRaw("CASE WHEN sempro_attendances.status = 'pending' THEN 0 ELSE 1 END")
            ->orderByDesc('sempro_attendances.updated_at');

        if (Schema::hasTable('student_profiles') && Schema::hasColumn('student_profiles', 'nim')) {
            $query->leftJoin('student_profiles', 'student_profiles.user_id', '=', 'users.id')
                ->addSelect('student_profiles.nim as student_nim');
        }

        if (! $user->isSuperAdmin()) {
            $orgIds = $user->roleAssignments()
                ->whereNull('revoked_at')
                ->whereHas('role', fn ($q) => $q->where('slug', 'lecturer'))
                ->whereHas('organization', fn ($q) => $q->where('is_active', true))
                ->pluck('organization_id');

            $query->whereIn('events.organization_id', $orgIds);
        }

        if (! empty($filters['status']) && $filters['status'] !== 'all') {
            $query->where('sempro_attendances.status', $filters['status']);
        }
        if (! empty($filters['event_id'])) {
            $query->where('sempro_attendances.event_id', $filters['event_id']);
        }

        $rows = $query->get()->map(function ($row) {
            $paths = json_decode($row->proof_paths ?? '[]', true) ?: [];
            $row->proof_urls = collect($paths)->map(fn ($p) => url(Storage::url($p)))->values()->all();
            $row->submission_count = (int) $row->submission_count;
            unset($row->proof_paths);
            return $row;
        });

        return response()->json(['data' => $rows]);
    }

    public function review(Request $request, SemproAttendance $semproAttendance): JsonResponse
    {
        $user = $request->user();
        if (! $user->isSuperAdmin() && ! $user->hasActiveRole('lecturer')) {
            abort(403, 'Validasi kehadiran Sempro hanya dapat dilakukan oleh Dosen / Staff Prodi.');
        }

        $event = Event::query()->findOrFail($semproAttendance->event_id);

        if (! $user->isSuperAdmin() && ! $user->hasActiveRole('lecturer', (int) $event->organization_id)) {
            abort(403, 'Anda tidak ditugaskan pada unit / prodi untuk Sempro ini.');
        }

        $validated = $request->validate([
            'decision' => ['required', Rule::in(['approved', 'rejected'])],
            'rejection_reason' => ['required_if:decision,rejected', 'nullable', 'string', 'min:5', 'max:500'],
        ], [
            'rejection_reason.required_if' => 'Alasan penolakan wajib diisi minimal 5 karakter.',
            'rejection_reason.min' => 'Alasan penolakan minimal 5 karakter.',
        ]);

        $isApproved = $validated['decision'] === 'approved';

        $semproAttendance->update([
            'status' => $validated['decision'],
            'reviewed_by' => $user->id,
            'reviewed_at' => now(),
            'rejection_reason' => $isApproved ? null : trim($validated['rejection_reason']),
        ]);

        $student = User::query()->find($semproAttendance->student_user_id);
        if ($student) {
            if ($isApproved) {
                $student->notify(new GaneSpaceNotice(
                    'Kehadiran Sempro Disetujui (+1 Progress)',
                    "Kehadiran kamu pada Sempro \"{$semproAttendance->watched_title}\" telah di-ACC oleh Dosen / Staff. Progress Seminar Proposal kamu bertambah +1.",
                    '/student/dashboard'
                ));
            } else {
                $student->notify(new GaneSpaceNotice(
                    'Bukti Kehadiran Sempro Ditolak',
                    "Bukti kehadiran Sempro \"{$semproAttendance->watched_title}\" ditolak. Alasan: {$semproAttendance->rejection_reason}",
                    '/student/dashboard'
                ));
            }
        }

        return response()->json([
            'message' => $isApproved ? 'Kehadiran Sempro disetujui.' : 'Bukti kehadiran Sempro ditolak.',
            'data' => $semproAttendance->fresh(),
        ]);
    }

    private function ensureReminderNotification(User $user, object $reg): void
    {
        $alreadySent = DB::table('notifications')
            ->where('notifiable_id', $user->id)
            ->where('data', 'like', '%"sempro_reminder_reg_id":' . (int) $reg->registration_id . '%')
            ->exists();

        if (! $alreadySent) {
            $user->notify(new GaneSpaceNotice(
                'Upload Bukti Kehadiran Sempro',
                "Kegiatan \"{$reg->event_title}\" sudah dimulai. Unggah foto bukti dan judul Sempro yang ditonton untuk menambah progress Sempro.",
                '/student/dashboard',
                ['sempro_reminder_reg_id' => (int) $reg->registration_id]
            ));
        }
    }

    private function resolveSemproTarget(int $userId): int
    {
        if (! Schema::hasTable('student_profiles') || ! Schema::hasTable('study_programs') || ! Schema::hasColumn('study_programs', 'sempro_target')) {
            return 10;
        }

        $profile = DB::table('student_profiles')->where('user_id', $userId)->first();
        if (! $profile || empty($profile->study_program_id)) {
            return 10;
        }

        $sp = DB::table('study_programs')->where('id', $profile->study_program_id)->first();
        return max(1, (int) ($sp->sempro_target ?? 10));
    }
}