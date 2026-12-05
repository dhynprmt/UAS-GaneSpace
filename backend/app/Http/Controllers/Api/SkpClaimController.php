<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Event;
use App\Models\SkpClaim;
use App\Models\User;
use App\Notifications\GaneSpaceNotice;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

class SkpClaimController extends Controller
{
    private const MAX_SUBMISSIONS = 3;
    private const MAX_PROOFS = 3;

    private function toUtcCarbon(mixed $value): ?Carbon
    {
        if (empty($value)) {
            return null;
        }

        if ($value instanceof Carbon) {
            return $value->copy()->timezone('UTC');
        }

        return Carbon::parse((string) $value, 'UTC');
    }

    private function rawEventUtc(Event $event, string $column): ?Carbon
    {
        $raw = $event->getRawOriginal($column);
        if (! empty($raw)) {
            return Carbon::parse((string) $raw, 'UTC');
        }

        return $this->toUtcCarbon($event->{$column});
    }

    private function hasEventStarted(Event $event): bool
    {
        $dt = $this->rawEventUtc($event, 'start_at');

        return $dt !== null && now('UTC')->gte($dt);
    }

    public function studentSummary(Request $request): JsonResponse
    {
        try {
            $user = $request->user();
            $facultyInfo = $this->resolveStudentFaculty($user->id);

            $claims = SkpClaim::query()
                ->where('student_user_id', $user->id)
                ->get();

            $claimsByEvent = $claims->keyBy('event_id');
            $claimedEventIds = $claims->pluck('event_id')->unique()->values()->all();

            // 1. Booking aktif mahasiswa untuk event ber-SKP (Akademik)
            $activeRegs = DB::table('registrations')
                ->where('student_user_id', $user->id)
                ->where('status', 'active')
                ->orderByDesc('registered_at')
                ->get(['id', 'event_id', 'registration_code', 'registered_at']);

            $regEventIds = $activeRegs->pluck('event_id')->unique()->values()->all();

            $registeredEvents = empty($regEventIds)
                ? collect()
                : Event::query()
                    ->with(['organization', 'eventType.category'])
                    ->whereIn('id', $regEventIds)
                    ->whereNull('deleted_at')
                    ->where('has_skp', true)
                    ->where('skp_points', '>', 0)
                    ->get()
                    ->keyBy('id');

            $itemsByEvent = [];

            foreach ($activeRegs as $reg) {
                $event = $registeredEvents->get($reg->event_id);
                if (! $event) {
                    continue;
                }

                $hasStarted = $this->hasEventStarted($event);
                if ($hasStarted && ! $claimsByEvent->has($event->id)) {
                    $this->ensureUploadReminderNotification($user, (int) $reg->id, $event);
                }

                $claim = $claimsByEvent->get($event->id);
                $proofUrls = $claim
                    ? collect($claim->proof_paths ?? [])->map(fn ($p) => url(Storage::url($p)))->values()->all()
                    : [];
                $categorySlug = strtolower((string) ($event->eventType?->category?->slug ?? 'academic'));

                $itemsByEvent[$event->id] = [
                    'claim_id' => $claim?->id,
                    'registration_id' => (int) $reg->id,
                    'registration_code' => $reg->registration_code,
                    'event_id' => (int) $event->id,
                    'event_title' => $event->title,
                    'event_slug' => $event->slug,
                    'event_domain' => $categorySlug === 'non-academic' ? 'non_academic' : 'academic',
                    'organization_name' => $event->organization?->name ?? '-',
                    'start_at' => $this->rawEventUtc($event, 'start_at')?->toIso8601String(),
                    'end_at' => $this->rawEventUtc($event, 'end_at')?->toIso8601String(),
                    'is_event_started' => $hasStarted,
                    'skp_points' => (int) ($claim?->skp_points ?? $event->skp_points),
                    'status' => $claim?->status ?? 'not_submitted',
                    'proof_urls' => $proofUrls,
                    'student_notes' => $claim?->student_notes,
                    'submission_count' => (int) ($claim?->submission_count ?? 0),
                    'max_submissions' => self::MAX_SUBMISSIONS,
                    'can_submit' => $hasStarted && (! $claim || ($claim->status === 'rejected' && $claim->submission_count < self::MAX_SUBMISSIONS)),
                    'rejection_reason' => $claim?->rejection_reason,
                    'reviewed_at' => $claim?->reviewed_at,
                ];
            }

            // 2. Event Non-Akademik terpublikasi yang memiliki poin SKP (tanpa booking internal)
            $nonAcademicEvents = Event::query()
                ->with(['organization', 'eventType.category'])
                ->whereHas('eventType.category', fn ($q) => $q->where('slug', 'non-academic'))
                ->whereNull('deleted_at')
                ->whereNull('cancelled_at')
                ->where('has_skp', true)
                ->where('skp_points', '>', 0)
                ->where(function ($q) use ($claimedEventIds) {
                    $q->where('publication_status', 'published');
                    if (! empty($claimedEventIds)) {
                        $q->orWhereIn('id', $claimedEventIds);
                    }
                })
                ->orderByDesc('start_at')
                ->get();

            foreach ($nonAcademicEvents as $ev) {
                if (isset($itemsByEvent[$ev->id])) {
                    continue;
                }

                $claim = $claimsByEvent->get($ev->id);
                $hasStarted = $this->hasEventStarted($ev);
                $proofUrls = $claim
                    ? collect($claim->proof_paths ?? [])->map(fn ($p) => url(Storage::url($p)))->values()->all()
                    : [];

                $itemsByEvent[$ev->id] = [
                    'claim_id' => $claim?->id,
                    'registration_id' => null,
                    'registration_code' => null,
                    'event_id' => (int) $ev->id,
                    'event_title' => $ev->title,
                    'event_slug' => $ev->slug,
                    'event_domain' => 'non_academic',
                    'organization_name' => $ev->organization?->name ?? '-',
                    'start_at' => $this->rawEventUtc($ev, 'start_at')?->toIso8601String(),
                    'end_at' => $this->rawEventUtc($ev, 'end_at')?->toIso8601String(),
                    'is_event_started' => $hasStarted,
                    'skp_points' => (int) ($claim?->skp_points ?? $ev->skp_points),
                    'status' => $claim?->status ?? 'not_submitted',
                    'proof_urls' => $proofUrls,
                    'student_notes' => $claim?->student_notes,
                    'submission_count' => (int) ($claim?->submission_count ?? 0),
                    'max_submissions' => self::MAX_SUBMISSIONS,
                    'can_submit' => $hasStarted && (! $claim || ($claim->status === 'rejected' && $claim->submission_count < self::MAX_SUBMISSIONS)),
                    'rejection_reason' => $claim?->rejection_reason,
                    'reviewed_at' => $claim?->reviewed_at,
                ];
            }

            $items = collect(array_values($itemsByEvent))
                ->sortByDesc(fn ($item) => sprintf(
                    '%d-%d-%s',
                    $item['status'] !== 'not_submitted' ? 1 : 0,
                    $item['is_event_started'] ? 1 : 0,
                    $item['start_at'] ?? ''
                ))
                ->values();

            $approvedSkp = (int) SkpClaim::query()
                ->where('student_user_id', $user->id)
                ->where('status', 'approved')
                ->sum('skp_points');

            $pendingSkp = (int) SkpClaim::query()
                ->where('student_user_id', $user->id)
                ->where('status', 'pending')
                ->sum('skp_points');

            $target = max(1, (int)$facultyInfo['skp_target']);

            return response()->json([
                'data' => [
                    'approved_skp' => $approvedSkp,
                    'pending_skp' => $pendingSkp,
                    'skp_target' => $target,
                    'progress_percent' => min(100, (int) round(($approvedSkp / $target) * 100)),
                    'faculty_name' =>$facultyInfo['faculty_name'],
                    'max_proofs' => self::MAX_PROOFS,
                    'max_submissions' => self::MAX_SUBMISSIONS,
                    'items' => $items,
                ],
            ]);
        } catch (\Throwable $e) {
            Log::error('SkpClaimController::studentSummary error', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return response()->json([
                'message' => 'Gagal memuat data SKP: ' . $e->getMessage(),
            ], 422);
        }
    }

    public function storeStudentClaim(Request $request): JsonResponse
    {
        $validated =$request->validate([
            'event_id' => ['nullable', 'integer', 'exists:events,id'],
            'registration_id' => ['nullable', 'integer', 'exists:registrations,id'],
            'proofs' => ['required', 'array', 'min:1', 'max:' . self::MAX_PROOFS],
            'proofs.*' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:3072'],
            'student_notes' => ['nullable', 'string', 'max:300'],
        ], [
            'proofs.required' => 'Unggah minimal 1 foto bukti kehadiran atau partisipasi.',
            'proofs.max' => 'Maksimal 3 foto bukti untuk setiap kegiatan.',
            'proofs.*.image' => 'File bukti harus berupa gambar.',
            'proofs.*.mimes' => 'Format foto harus JPG, JPEG, PNG, atau WEBP.',
            'proofs.*.max' => 'Ukuran setiap foto maksimal 3 MB.',
            'student_notes.max' => 'Catatan maksimal 300 karakter.',
        ]);

        if (empty($validated['event_id']) && empty($validated['registration_id'])) {
            return response()->json(['message' => 'Pilih kegiatan yang ingin diklaim SKP-nya.'], 422);
        }

        $user = $request->user();$registrationId = null;

        if (! empty($validated['event_id'])) {
            $event = Event::query()->with(['eventType.category'])->find($validated['event_id']);
        } else {
            $regLookup = DB::table('registrations')
                ->where('id', $validated['registration_id'])
                ->where('student_user_id', $user->id)
                ->first();
            $event = $regLookup ? Event::query()->with(['eventType.category'])->find($regLookup->event_id) : null;
        }

        if (! $event ||$event->cancelled_at !== null) {
            return response()->json(['message' => 'Kegiatan tidak ditemukan atau sudah dibatalkan.'], 404);
        }

        if (! $event->has_skp || (int)$event->skp_points <= 0) {
            return response()->json(['message' => 'Kegiatan ini tidak menyediakan poin SKP Kegiatan.'], 422);
        }

        $categorySlug = strtolower((string) ($event->eventType?->category?->slug ?? 'academic'));
        $isNonAcademic =$categorySlug === 'non-academic';

        if ($isNonAcademic) {
            if ($event->publication_status !== 'published') {
                return response()->json(['message' => 'Kegiatan Non-Akademik ini belum dipublikasikan.'], 422);
            }$registrationId = null;
        } else {
            $regQuery = DB::table('registrations')
                ->where('event_id', $event->id)
                ->where('student_user_id', $user->id)
                ->where('status', 'active');

            if (! empty($validated['registration_id'])) {
                $regQuery->where('id',$validated['registration_id']);
            }

            $registration =$regQuery->first();
            if (! $registration) {
                return response()->json([
                    'message' => 'Pendaftaran aktif untuk kegiatan akademik ini tidak ditemukan.',
                ], 404);
            }
            $registrationId = (int)$registration->id;
        }

        if (! $this->hasEventStarted($event)) {$openWita = $this->rawEventUtc($event, 'start_at')
                ?->setTimezone('Asia/Makassar')
                ->format('d M Y, H:i') . ' WITA';

            return response()->json([
                'message' => "Upload bukti SKP baru dibuka saat kegiatan dimulai ({$openWita}).",
            ], 422);
        }

        $existing = SkpClaim::query()
            ->where('student_user_id', $user->id)
            ->where('event_id', $event->id)
            ->first();

        if ($existing) {
            if ($existing->status === 'approved') {
                return response()->json(['message' => 'Klaim SKP untuk kegiatan ini sudah disetujui.'], 422);
            }
            if ($existing->status === 'pending') {
                return response()->json(['message' => 'Bukti SKP sedang menunggu validasi Event Admin.'], 422);
            }
            if ($existing->submission_count >= self::MAX_SUBMISSIONS) {
                return response()->json(['message' => 'Batas maksimal pengajuan ulang (3 kali) telah tercapai.'], 422);
            }
        }

        $paths = [];
        foreach ($request->file('proofs') as$file) {
            $paths[] =$file->store("skp-proofs/{$event->id}/{$user->id}", 'public');
        }

        try {
            if ($existing) {
                foreach ($existing->proof_paths ?? [] as $oldPath) {
                    Storage::disk('public')->delete($oldPath);
                }
                $existing->update([
                    'registration_id' => $registrationId,
                    'proof_paths' => $paths,
                    'student_notes' => $validated['student_notes'] ?? null,
                    'status' => 'pending',
                    'submission_count' => $existing->submission_count + 1,
                    'reviewed_by' => null,
                    'reviewed_at' => null,
                    'rejection_reason' => null,
                ]);
                $claim =$existing->fresh();
            } else {
                $claim = SkpClaim::create([
                    'registration_id' => $registrationId,
                    'event_id' => $event->id,
                    'student_user_id' => $user->id,
                    'skp_points' => (int) $event->skp_points,
                    'status' => 'pending',
                    'proof_paths' => $paths,
                    'student_notes' => $validated['student_notes'] ?? null,
                    'submission_count' => 1,
                ]);
            }
        } catch (\Throwable $e) {
            Log::error('SkpClaimController::storeStudentClaim error', ['error' => $e->getMessage()]);

            return response()->json([
                'message' => 'Gagal menyimpan bukti SKP: ' . $e->getMessage(),
            ], 422);
        }

        return response()->json([
            'message' => 'Bukti SKP berhasil dikirim dan menunggu validasi Event Admin.',
            'data' => $claim,
        ], 201);
    }

    public function adminIndex(Request $request): JsonResponse
    {
        $user =$request->user();
        if (! $user->isSuperAdmin() && !$user->hasActiveRole('event_admin')) {
            abort(403, 'Akses Event Admin diperlukan.');
        }

        $filters =$request->validate([
            'status' => ['nullable', Rule::in(['all', 'pending', 'approved', 'rejected'])],
            'event_id' => ['nullable', 'integer', 'exists:events,id'],
        ]);

        try {
            if (! Schema::hasTable('skp_claims')) {
                return response()->json(['data' => []]);
            }

            $nameCol = Schema::hasColumn('users', 'name')
                ? 'users.name'
                : (Schema::hasColumn('users', 'full_name') ? 'users.full_name' : 'users.email');

            $query = DB::table('skp_claims')
                ->join('events', 'events.id', '=', 'skp_claims.event_id')
                ->join('organizations', 'organizations.id', '=', 'events.organization_id')
                ->join('users', 'users.id', '=', 'skp_claims.student_user_id')
                ->leftJoin('registrations', 'registrations.id', '=', 'skp_claims.registration_id')
                ->select(
                    'skp_claims.*',
                    'events.title as event_title',
                    'events.organization_id',
                    'organizations.name as organization_name',
                    DB::raw("{$nameCol} as student_name"),
                    'users.email as student_email',
                    'registrations.registration_code'
                )
                ->orderByRaw("CASE WHEN skp_claims.status = 'pending' THEN 0 ELSE 1 END")
                ->orderByDesc('skp_claims.updated_at');

            if (
                Schema::hasTable('student_profiles')
                && Schema::hasColumn('student_profiles', 'nim')
                && Schema::hasColumn('student_profiles', 'user_id')
            ) {
                $query->leftJoin('student_profiles', 'student_profiles.user_id', '=', 'users.id')
                    ->addSelect('student_profiles.nim as student_nim');
            }

            if (! $user->isSuperAdmin()) {
                $orgIds =$user->roleAssignments()
                    ->whereNull('revoked_at')
                    ->whereHas('role', fn ($q) =>$q->where('slug', 'event_admin'))
                    ->whereHas('organization', fn ($q) =>$q->where('is_active', true))
                    ->pluck('organization_id');

                $query->whereIn('events.organization_id',$orgIds);
            }

            if (! empty($filters['status']) &&$filters['status'] !== 'all') {
                $query->where('skp_claims.status',$filters['status']);
            }
            if (! empty($filters['event_id'])) {
                $query->where('skp_claims.event_id',$filters['event_id']);
            }

            $rawRows =$query->get();
            $eventIds =$rawRows->pluck('event_id')->unique()->values()->all();
            $eventsById = empty($eventIds)
                ? collect()
                : Event::withTrashed()
                    ->with(['eventType.category'])
                    ->whereIn('id', $eventIds)
                    ->get()
                    ->keyBy('id');

            $rows =$rawRows->map(function ($row) use ($eventsById) {
                $paths = is_string($row->proof_paths)
                    ? (json_decode($row->proof_paths, true) ?: [])
                    : (is_array($row->proof_paths) ? $row->proof_paths : []);$ev = $eventsById->get($row->event_id);
                $row->event_domain =$ev?->eventType?->category?->slug ?? 'academic';
                $row->proof_urls = collect($paths)->map(fn ($p) => url(Storage::url($p)))->values()->all();
                $row->skp_points = (int)$row->skp_points;
                $row->submission_count = (int)$row->submission_count;
                $row->registration_code =$row->registration_code ?: 'Non-Akademik (Eksternal)';
                unset($row->proof_paths);
                return $row;
            });

            return response()->json(['data' => $rows]);
        } catch (\Throwable $e) {
            Log::error('SkpClaimController::adminIndex error', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return response()->json([
                'message' => 'Gagal memuat pengajuan SKP: ' . $e->getMessage(),
            ], 422);
        }
    }

    public function review(Request $request, SkpClaim$skpClaim): JsonResponse
    {
        $user =$request->user();
        $event = Event::query()->findOrFail($skpClaim->event_id);

        if (! $user->isSuperAdmin() && ! $user->managesOrganization((int)$event->organization_id)) {
            abort(403, 'Anda tidak memiliki akses untuk memvalidasi kegiatan organisasi ini.');
        }

        $validated =$request->validate([
            'decision' => ['required', Rule::in(['approved', 'rejected'])],
            'rejection_reason' => ['required_if:decision,rejected', 'nullable', 'string', 'min:5', 'max:500'],
        ], [
            'rejection_reason.required_if' => 'Alasan penolakan wajib diisi minimal 5 karakter.',
            'rejection_reason.min' => 'Alasan penolakan minimal 5 karakter.',
        ]);

        $isApproved =$validated['decision'] === 'approved';

        $skpClaim->update([
            'status' => $validated['decision'],
            'reviewed_by' => $user->id,
            'reviewed_at' => now(),
            'rejection_reason' => $isApproved ? null : trim($validated['rejection_reason']),
        ]);

        $student = User::query()->find($skpClaim->student_user_id);
        if ($student) {
            try {
                if ($isApproved) {$student->notify(new GaneSpaceNotice(
                        "Klaim SKP Disetujui (+{$skpClaim->skp_points} SKP)",
                        "Bukti kegiatan \"{$event->title}\" telah divalidasi oleh Event Admin. Poin SKP Kegiatan kamu bertambah {$skpClaim->skp_points} poin.",
                        '/student/dashboard'
                    ));
                } else {
                    $student->notify(new GaneSpaceNotice(
                        'Bukti SKP Ditolak - Perlu Upload Ulang',
                        "Bukti kegiatan \"{$event->title}\" ditolak. Alasan: {$skpClaim->rejection_reason}",
                        '/student/dashboard'
                    ));
                }
            } catch (\Throwable $e) {
                Log::warning('SkpClaimController::review notify failed', ['error' => $e->getMessage()]);
            }
        }

        return response()->json([
            'message' => $isApproved ? 'Klaim SKP disetujui.' : 'Klaim SKP ditolak.',
            'data' => $skpClaim->fresh(),
        ]);
    }

    private function ensureUploadReminderNotification(User $user, int $registrationId, Event$event): void
    {
        try {
            if (! Schema::hasTable('notifications')) {
                return;
            }

            $alreadySent = DB::table('notifications')
                ->where('notifiable_id', $user->id)
                ->where('data', 'like', '%"skp_reminder_reg_id":' . $registrationId . '%')
                ->exists();

            if (! $alreadySent) {$user->notify(new GaneSpaceNotice(
                    "Upload Bukti Kegiatan (+{$event->skp_points} SKP)",
                    "Kegiatan \"{$event->title}\" sudah dimulai. Unggah foto bukti keikutsertaan (maksimal 3 foto) untuk klaim {$event->skp_points} poin SKP Kegiatan.",
                    '/student/dashboard',
                    ['skp_reminder_reg_id' => $registrationId]
                ));
            }
        } catch (\Throwable $e) {
            Log::warning('SkpClaimController::ensureUploadReminderNotification skipped', [
                'error' => $e->getMessage(),
            ]);
        }
    }

    private function resolveStudentFaculty(int $userId): array
    {
        $default = ['faculty_name' => 'Fakultas', 'skp_target' => 100];

        if (! Schema::hasTable('student_profiles') || ! Schema::hasTable('faculties')) {
            return $default;
        }

        $profile = DB::table('student_profiles')->where('user_id',$userId)->first();
        if (! $profile) {
            return $default;
        }

        $facultyId = null;
        if (isset($profile->faculty_id) &&$profile->faculty_id) {
            $facultyId =$profile->faculty_id;
        } elseif (isset($profile->study_program_id) &&$profile->study_program_id && Schema::hasTable('study_programs')) {
            $sp = DB::table('study_programs')->where('id',$profile->study_program_id)->first();
            if ($sp && isset($sp->department_id) && Schema::hasTable('departments')) {
                $dept = DB::table('departments')->where('id',$sp->department_id)->first();
                $facultyId =$dept->faculty_id ?? null;
            } elseif ($sp && isset($sp->faculty_id)) {
                $facultyId =$sp->faculty_id;
            }
        }

        if (! $facultyId) {
            return $default;
        }

        $faculty = DB::table('faculties')->where('id',$facultyId)->first();
        if (! $faculty) {
            return $default;
        }

        return [
            'faculty_name' => $faculty->name ?? 'Fakultas',
            'skp_target' => (int) ($faculty->skp_target ?? 100),
        ];
    }
}   