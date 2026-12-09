<?php

namespace App\Http\Controllers\Api\Me;

use App\Http\Controllers\Controller;
use App\Http\Resources\RegistrationResource;
use App\Models\Event;
use App\Models\Registration;
use App\Models\User;
use App\Services\AcademicRegistrationService;
use App\Services\RegistrationReceiptService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;

class AcademicRegistrationController extends Controller
{
    private function isSemproEvent(Event $event): bool
    {
        $event->loadMissing('eventType');
        $slug = strtolower((string) ($event->eventType?->slug ?? ''));
        $name = strtolower((string) ($event->eventType?->name ?? ''));

        return str_contains($slug, 'sempro')
            || str_contains($slug, 'seminar-proposal')
            || str_contains($slug, 'proposal-seminar')
            || str_contains($name, 'seminar proposal')
            || str_contains($name, 'proposal seminar');
    }

    private function resolveStudentFacultyId(User $user): ?int
    {
        if (! Schema::hasTable('student_profiles')) {
            return null;
        }

        $profile = DB::table('student_profiles')->where('user_id', $user->id)->first();
        if (! $profile) {
            return null;
        }

        if (! empty($profile->faculty_id)) {
            return (int) $profile->faculty_id;
        }

        if (! empty($profile->study_program_id) && Schema::hasTable('study_programs')) {
            $sp = DB::table('study_programs')->where('id', $profile->study_program_id)->first();
            if ($sp && ! empty($sp->department_id) && Schema::hasTable('departments')) {
                $dept = DB::table('departments')->where('id', $sp->department_id)->first();
                return ! empty($dept->faculty_id) ? (int) $dept->faculty_id : null;
            }
            if ($sp && ! empty($sp->faculty_id)) {
                return (int) $sp->faculty_id;
            }
        }

        return null;
    }

    private function resolveEventFaculty(Event $event): ?array
    {
        $event->loadMissing('organization.faculty');
        $org = $event->organization;
        if (! $org) {
            return null;
        }

        if (! empty($org->faculty_id)) {
            return [
                'id' => (int) $org->faculty_id,
                'name' => $org->faculty?->name ?? $org->name,
            ];
        }

        if (Schema::hasTable('faculties')) {
            $matched = DB::table('faculties')
                ->whereRaw('LOWER(name) = ?', [strtolower((string) $org->name)])
                ->first();
            if ($matched) {
                return ['id' => (int) $matched->id, 'name' => $matched->name];
            }
        }

        return null;
    }

    private function computeCanCancel(Registration $registration): bool
    {
        if ($registration->status !== 'active') {
            return false;
        }

        $startRaw = $registration->event?->getRawOriginal('start_at')
            ?? ($registration->event_snapshot['start_at'] ?? null);

        if (empty($startRaw)) {
            return true;
        }

        return now('UTC')->lt(Carbon::parse((string) $startRaw, 'UTC'));
    }

    private function extractCancellationReason(Registration $registration): ?string
    {
        if (! empty($registration->cancellation_reason)) {
            return (string) $registration->cancellation_reason;
        }

        $snapshot = is_array($registration->participant_snapshot) ? $registration->participant_snapshot : [];
        return ! empty($snapshot['cancellation_reason']) ? (string) $snapshot['cancellation_reason'] : null;
    }

    public function store(Request $request, Event $event, AcademicRegistrationService $service)
    {
        $user = $request->user();

        // Kunci pendaftaran Sempro lintas fakultas
        if ($this->isSemproEvent($event)) {
            $studentFacultyId = $this->resolveStudentFacultyId($user);
            $eventFaculty = $this->resolveEventFaculty($event);

            if (! $studentFacultyId) {
                return response()->json([
                    'message' => 'Data Fakultas / Program Studi pada profil mahasiswa belum lengkap untuk mendaftar Seminar Proposal.',
                ], 422);
            }

            if ($eventFaculty && $studentFacultyId !== $eventFaculty['id']) {
                return response()->json([
                    'message' => "Pendaftaran ditolak. Jadwal Seminar Proposal ini khusus untuk mahasiswa {$eventFaculty['name']}.",
                ], 403);
            }
        }

        $record = $service->register($user, $event);

        return (new RegistrationResource($record))->additional([
            'message' => 'Pendaftaran berhasil.',
            'registration_id' => $record->id,
        ])->response()->setStatusCode(201);
    }

    public function index(Request $request)
    {
        $filter = $request->validate(['status' => 'sometimes|in:active,cancelled']);
        $paginator = $request->user()->registrations()->with('event')
            ->when(isset($filter['status']), fn ($q) => $q->where('status', $filter['status']))
            ->latest('id')
            ->paginate(50);

        $modelsById = $paginator->getCollection()->keyBy('id');
        $payload = RegistrationResource::collection($paginator)->response()->getData(true);

        if (! empty($payload['data']) && is_array($payload['data'])) {
            foreach ($payload['data'] as &$row) {
                $model = $modelsById->get($row['id'] ?? null);
                if ($model) {
                    $row['can_cancel'] = $this->computeCanCancel($model);
                    $row['cancellation_reason'] = $this->extractCancellationReason($model);
                }
            }
            unset($row);
        }

        return response()->json($payload);
    }

    public function show(Request $request, Registration $registration)
    {
        abort_unless($registration->student_user_id === $request->user()->id, 404);
        $registration->loadMissing('event');

        $payload = (new RegistrationResource($registration))->additional([
            'verification_url' => app(RegistrationReceiptService::class)->verificationUrl($registration),
        ])->response()->getData(true);

        if (isset($payload['data']) && is_array($payload['data'])) {
            $payload['data']['can_cancel'] = $this->computeCanCancel($registration);
            $payload['data']['cancellation_reason'] = $this->extractCancellationReason($registration);
        }

        return response()->json($payload);
    }

    public function cancel(Request $request, Registration $registration, AcademicRegistrationService $service)
    {
        abort_unless($registration->student_user_id === $request->user()->id, 404);
        $registration->loadMissing('event');

        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:5', 'max:500'],
        ], [
            'reason.required' => 'Alasan pembatalan wajib diisi.',
            'reason.min' => 'Alasan pembatalan minimal 5 karakter.',
            'reason.max' => 'Alasan pembatalan maksimal 500 karakter.',
        ]);

        if ($registration->status !== 'active') {
            return response()->json(['message' => 'Pendaftaran ini sudah dibatalkan sebelumnya.'], 422);
        }

        if (! $this->computeCanCancel($registration)) {
            return response()->json([
                'message' => 'Pendaftaran tidak dapat dibatalkan karena kegiatan sudah dimulai.',
            ], 422);
        }

        $service->cancel($request->user(), $registration);

        $reason = trim($validated['reason']);
        $registration->refresh();

        $updates = [];
        if (Schema::hasColumn('registrations', 'cancellation_reason')) {
            $updates['cancellation_reason'] = $reason;
        }
        $snapshot = is_array($registration->participant_snapshot) ? $registration->participant_snapshot : [];
        $snapshot['cancellation_reason'] = $reason;
        $updates['participant_snapshot'] = $snapshot;

        $registration->forceFill($updates)->save();

        return response()->json([
            'message' => 'Pendaftaran berhasil dibatalkan.',
            'cancellation_reason' => $reason,
        ]);
    }

    public function participants(Request $request, Event $event)
    {
        $user = $request->user();
        $canLecturerView = $this->isSemproEvent($event)
            && ($user->isSuperAdmin() || $user->hasActiveRole('lecturer', (int) $event->organization_id));

        if (! Gate::allows('viewParticipants', $event) && ! $canLecturerView) {
            abort(403, 'Anda tidak memiliki izin melihat daftar peserta kegiatan ini.');
        }

        $filter = $request->validate([
            'status' => 'sometimes|in:active,cancelled',
            'search' => 'nullable|string|max:120',
        ]);

        $rows = $event->registrations()->with('event')
            ->when(isset($filter['status']), fn ($q) => $q->where('status', $filter['status']))
            ->when(filled($filter['search'] ?? null), fn ($q) => $q->where(function ($q) use ($filter) {
                foreach (['name', 'nim', 'study_program'] as $key) {
                    $q->orWhere("participant_snapshot->$key", 'like', '%' . $filter['search'] . '%');
                }
            }))
            ->latest('id')
            ->paginate(50);

        return RegistrationResource::collection($rows);
    }
}