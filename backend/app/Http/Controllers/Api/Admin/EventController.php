<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Events\StoreEventRequest;
use App\Http\Requests\Events\UpdateEventRequest;
use App\Http\Resources\EventResource;
use App\Models\Event;
use App\Models\User;
use App\Services\EventService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class EventController extends Controller
{
    public function __construct(private readonly EventService $events)
    {
    }

    private function isSemproEventType(int $eventTypeId): bool
    {
        $type = DB::table('event_types')->where('id', $eventTypeId)->first();
        if (! $type) {
            return false;
        }

        $slug = strtolower((string) ($type->slug ?? ''));
        $name = strtolower((string) ($type->name ?? ''));

        return str_contains($slug, 'sempro')
            || str_contains($slug, 'seminar-proposal')
            || str_contains($slug, 'proposal-seminar')
            || str_contains($name, 'seminar proposal')
            || str_contains($name, 'proposal seminar');
    }

    private function validateScheduleConsistency(array $data): void
    {
        $errors = [];

        $startAt = ! empty($data['start_at']) ? Carbon::parse($data['start_at']) : null;
        $endAt = ! empty($data['end_at']) ? Carbon::parse($data['end_at']) : null;
        $regOpens = ! empty($data['registration_opens_at']) ? Carbon::parse($data['registration_opens_at']) : null;
        $regCloses = ! empty($data['registration_closes_at']) ? Carbon::parse($data['registration_closes_at']) : null;

        if ($startAt && $endAt && $endAt->lte($startAt)) {
            $errors['end_at'][] = 'Waktu selesai kegiatan harus setelah waktu mulai.';
        }

        if ($startAt && $regOpens && $regOpens->gte($startAt)) {
            $errors['registration_opens_at'][] = 'Waktu buka registrasi harus sebelum kegiatan dimulai.';
        }

        if ($regOpens && $regCloses && $regCloses->lte($regOpens)) {
            $errors['registration_closes_at'][] = 'Waktu tutup registrasi harus setelah waktu buka registrasi.';
        }

        if ($startAt && $regCloses && $regCloses->gt($startAt)) {
            $errors['registration_closes_at'][] = 'Waktu tutup registrasi tidak boleh melewati waktu mulai kegiatan.';
        }

        if (! empty($errors)) {
            throw ValidationException::withMessages($errors);
        }
    }

    private function canManageEvent(User $user, Event $event): bool
    {
        if ($user->isSuperAdmin()) {
            return true;
        }

        $isSempro = $this->isSemproEventType((int) $event->event_type_id);
        $allowedRole = $isSempro ? 'lecturer' : 'event_admin';

        return $user->roleAssignments()
            ->whereNull('revoked_at')
            ->where('organization_id', $event->organization_id)
            ->whereHas('role', fn ($q) => $q->where('slug', $allowedRole))
            ->whereHas('organization', fn ($q) => $q->where('is_active', true))
            ->exists();
    }

    public function index(Request $request)
    {
        $filters = $request->validate([
            'organization_id' => ['nullable', 'integer', 'exists:organizations,id'],
            'publication_status' => ['nullable', Rule::in(['draft', 'published', 'unpublished'])],
            'scope' => ['nullable', Rule::in(['admin', 'lecturer'])],
            'q' => ['nullable', 'string', 'max:120'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $user = $request->user();
        $isSuper = $user->isSuperAdmin();
        $isEventAdmin = $user->hasActiveRole('event_admin');
        $isLecturer = $user->hasActiveRole('lecturer');

        if (! $isSuper && ! $isEventAdmin && ! $isLecturer) {
            abort(403, 'Akses Event Admin, Dosen / Staff, atau Super Admin diperlukan.');
        }

        $scope = $filters['scope'] ?? ($isLecturer && ! $isEventAdmin && ! $isSuper ? 'lecturer' : 'admin');

        $query = Event::query()->with(['organization', 'eventType.category', 'media'])
            ->withCount(['registrations as active_registrations_count' => fn ($q) => $q->where('status', 'active')]);

        if (! $isSuper) {
            $roleSlugs = $scope === 'lecturer' ? ['lecturer'] : ['event_admin'];
            $organizationIds = $user->roleAssignments()
                ->whereNull('revoked_at')
                ->whereHas('role', fn ($q) => $q->whereIn('slug', $roleSlugs))
                ->whereHas('organization', fn ($q) => $q->where('is_active', true))
                ->pluck('organization_id');

            if (isset($filters['organization_id']) && ! $organizationIds->contains((int) $filters['organization_id'])) {
                abort(403, 'Anda tidak ditugaskan pada organisasi ini.');
            }

            $query->whereIn('organization_id', $organizationIds);
        }

        if ($scope === 'lecturer') {
            $query->whereHas('eventType', function ($q) {
                $q->where('slug', 'like', '%sempro%')
                    ->orWhere('slug', 'like', '%seminar-proposal%')
                    ->orWhere('slug', 'like', '%proposal-seminar%')
                    ->orWhere('name', 'like', '%seminar proposal%')
                    ->orWhere('name', 'like', '%proposal seminar%');
            });
        } elseif (! $isSuper) {
            $query->whereHas('eventType', function ($q) {
                $q->where('slug', 'not like', '%sempro%')
                    ->where('slug', 'not like', '%seminar-proposal%')
                    ->where('slug', 'not like', '%proposal-seminar%')
                    ->where('name', 'not like', '%seminar proposal%')
                    ->where('name', 'not like', '%proposal seminar%');
            });
        }

        $query->when($filters['organization_id'] ?? null, fn ($q, $id) => $q->where('organization_id', $id))
            ->when($filters['publication_status'] ?? null, fn ($q, $status) => $q->where('publication_status', $status));

        if (! empty($filters['q'])) {
            $term = '%' . addcslashes($filters['q'], '%_') . '%';
            $query->where('title', 'like', $term);
        }

        return EventResource::collection(
            $query->orderByDesc('updated_at')->paginate($filters['per_page'] ?? 15)->withQueryString()
        );
    }

    public function store(StoreEventRequest $request)
    {
        $data = $request->validated();
        $this->validateScheduleConsistency($data);

        $user = $request->user();
        abort_unless($user->managesOrganization((int) $data['organization_id']), 403,
            'Anda tidak ditugaskan pada organisasi yang dipilih.');

        $isSempro = $this->isSemproEventType((int) $data['event_type_id']);

        if ($isSempro && ! $user->isSuperAdmin() && ! $user->hasActiveRole('lecturer')) {
            abort(403, 'Jadwal Seminar Proposal hanya dapat dibuat oleh Dosen / Staff Prodi.');
        }
        if (! $isSempro && ! $user->isSuperAdmin() && ! $user->hasActiveRole('event_admin')) {
            abort(403, 'Akun Dosen / Staff hanya dapat membuat jadwal Seminar Proposal.');
        }

        $skp = $request->validate([
            'has_skp' => ['nullable', 'boolean'],
            'skp_points' => ['nullable', 'integer', 'min:0', 'max:100'],
        ]);

        $hasSkp = $isSempro ? false : (bool) ($skp['has_skp'] ?? false);
        $skpPoints = $hasSkp ? max(1, (int) ($skp['skp_points'] ?? 1)) : 0;

        $event = $this->events->create($data, $user, $request);
        $event->forceFill([
            'has_skp' => $hasSkp,
            'skp_points' => $skpPoints,
        ])->save();

        return (new EventResource($event->fresh(['organization', 'eventType.category', 'media'])))
            ->response()
            ->setStatusCode(201);
    }

    public function show(Request $request, Event $event)
    {
        if (! Gate::allows('update', $event) && ! $this->canManageEvent($request->user(), $event)) {
            abort(403, 'Anda tidak memiliki izin melihat detail pengelolaan acara ini.');
        }

        $event->load(['organization', 'eventType.category', 'media'])
            ->loadCount(['registrations as active_registrations_count' => fn ($q) => $q->where('status', 'active')]);

        return new EventResource($event);
    }

    public function update(UpdateEventRequest $request, Event $event)
    {
        $data = $request->validated();
        $this->validateScheduleConsistency($data);

        $user = $request->user();
        abort_unless($user->managesOrganization((int) $data['organization_id']), 403,
            'Anda tidak ditugaskan pada organisasi yang dipilih.');

        $isSempro = $this->isSemproEventType((int) $data['event_type_id']);

        if ($isSempro && ! $user->isSuperAdmin() && ! $user->hasActiveRole('lecturer')) {
            abort(403, 'Jadwal Seminar Proposal hanya dapat diubah oleh Dosen / Staff Prodi.');
        }
        if (! $isSempro && ! $user->isSuperAdmin() && ! $user->hasActiveRole('event_admin')) {
            abort(403, 'Akun Dosen / Staff hanya dapat mengelola jadwal Seminar Proposal.');
        }

        $skp = $request->validate([
            'has_skp' => ['nullable', 'boolean'],
            'skp_points' => ['nullable', 'integer', 'min:0', 'max:100'],
        ]);

        $updated = $this->events->update($event, $data, $user, $request);

        if ($isSempro) {
            $updated->forceFill(['has_skp' => false, 'skp_points' => 0])->save();
        } elseif ($request->has('has_skp') || $request->has('skp_points')) {
            $hasSkp = (bool) ($skp['has_skp'] ?? false);
            $skpPoints = $hasSkp ? max(1, (int) ($skp['skp_points'] ?? 1)) : 0;

            $updated->forceFill([
                'has_skp' => $hasSkp,
                'skp_points' => $skpPoints,
            ])->save();
        }

        return new EventResource($updated->fresh(['organization', 'eventType.category', 'media']));
    }

    public function destroy(Request $request, Event $event)
    {
        if (! Gate::allows('delete', $event) && ! $this->canManageEvent($request->user(), $event)) {
            abort(403, 'Anda tidak memiliki izin mengarsipkan acara ini.');
        }

        try {
            $this->events->delete($event, $request->user(), $request);
        } catch (ValidationException $exception) {
            return response()->json([
                'message' => 'Event cannot be archived.',
                'errors' => $exception->errors(),
            ], 409);
        }

        return response()->json(['message' => 'Event archived successfully.']);
    }

    public function publish(Request $request, Event $event)
    {
        if (! Gate::allows('publish', $event) && ! $this->canManageEvent($request->user(), $event)) {
            abort(403, 'Anda tidak memiliki izin mempublikasikan acara ini.');
        }

        return new EventResource($this->events->setPublication($event, 'published', $request->user(), $request));
    }

    public function unpublish(Request $request, Event $event)
    {
        if (! Gate::allows('publish', $event) && ! $this->canManageEvent($request->user(), $event)) {
            abort(403, 'Anda tidak memiliki izin menarik publikasi acara ini.');
        }

        return new EventResource($this->events->setPublication($event, 'unpublished', $request->user(), $request));
    }
}