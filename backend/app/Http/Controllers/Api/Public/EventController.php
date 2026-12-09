<?php

namespace App\Http\Controllers\Api\Public;

use App\Http\Controllers\Controller;
use App\Http\Resources\EventResource;
use App\Models\Event;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;

class EventController extends Controller
{
    private function applySemproTypeFilter($query): void
    {
        $query->whereIn('slug', ['sempro', 'seminar-proposal', 'proposal-seminar'])
            ->orWhere('slug', 'like', '%sempro%')
            ->orWhere('slug', 'like', '%seminar-proposal%')
            ->orWhere('slug', 'like', '%proposal-seminar%')
            ->orWhere('name', 'like', '%seminar proposal%')
            ->orWhere('name', 'like', '%proposal seminar%');
    }

    private function isSemproEvent(Event $event): bool
    {
        $slug = strtolower((string) ($event->eventType?->slug ?? ''));
        $name = strtolower((string) ($event->eventType?->name ?? ''));

        return str_contains($slug, 'sempro')
            || str_contains($slug, 'seminar-proposal')
            || str_contains($slug, 'proposal-seminar')
            || str_contains($name, 'seminar proposal')
            || str_contains($name, 'proposal seminar');
    }

    private function resolveStudentFaculty(?User $user): ?array
    {
        if (! $user || ! Schema::hasTable('student_profiles')) {
            return null;
        }

        $profile = DB::table('student_profiles')->where('user_id', $user->id)->first();
        if (! $profile) {
            return null;
        }

        $facultyId = null;
        if (! empty($profile->faculty_id)) {
            $facultyId = (int) $profile->faculty_id;
        } elseif (! empty($profile->study_program_id) && Schema::hasTable('study_programs')) {
            $sp = DB::table('study_programs')->where('id', $profile->study_program_id)->first();
            if ($sp && ! empty($sp->department_id) && Schema::hasTable('departments')) {
                $dept = DB::table('departments')->where('id', $sp->department_id)->first();
                $facultyId = ! empty($dept->faculty_id) ? (int) $dept->faculty_id : null;
            } elseif ($sp && ! empty($sp->faculty_id)) {
                $facultyId = (int) $sp->faculty_id;
            }
        }

        if (! $facultyId) {
            return null;
        }

        $faculty = Schema::hasTable('faculties')
            ? DB::table('faculties')->where('id', $facultyId)->first()
            : null;

        return [
            'id' => $facultyId,
            'name' => $faculty->name ?? '',
        ];
    }

    private function resolveEventFaculty(Event $event): ?array
    {
        $org = $event->organization;
        if (! $org) {
            return null;
        }

        if (! empty($org->faculty_id)) {
            $faculty = Schema::hasTable('faculties')
                ? DB::table('faculties')->where('id', $org->faculty_id)->first()
                : null;

            return [
                'id' => (int) $org->faculty_id,
                'name' => $faculty->name ?? $org->name,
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

    public function index(Request $request)
    {
        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:120'],
            'category' => ['nullable', Rule::in(['academic', 'non-academic'])],
            'event_type' => ['nullable', 'string', 'max:100'],
            'organization' => ['nullable', 'string', 'max:180'],
            'location' => ['nullable', 'string', 'max:200'],
            'location_mode' => ['nullable', Rule::in(['onsite', 'online', 'hybrid'])],
            'period' => ['nullable', Rule::in(['upcoming', 'past', 'all'])],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:50'],
        ]);

        if (! empty($filters['from']) && ! empty($filters['to'])
            && Carbon::parse($filters['to'], 'Asia/Makassar')->lt(Carbon::parse($filters['from'], 'Asia/Makassar'))) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'to' => 'The to date must be on or after the from date.',
            ]);
        }

        $query = Event::query()
            ->where('publication_status', 'published')
            ->whereHas('organization', fn ($q) => $q->where('is_active', true))
            ->with(['organization', 'eventType.category', 'media'])
            ->withCount(['registrations as active_registrations_count' => fn ($q) => $q->where('status', 'active')]);

        // Isolasi jadwal Sempro khusus fakultas mahasiswa yang sedang login
        $user = $request->user('sanctum') ?? $request->user('web') ?? $request->user();
        if ($user && ! $user->isSuperAdmin() && ! $user->hasActiveRole('lecturer') && ! $user->hasActiveRole('event_admin')) {
            $studentFaculty = $this->resolveStudentFaculty($user);
            if ($studentFaculty) {
                $query->where(function ($outer) use ($studentFaculty) {
                    $outer->whereDoesntHave('eventType', fn ($t) => $this->applySemproTypeFilter($t))
                        ->orWhereHas('organization', function ($orgQ) use ($studentFaculty) {
                            $orgQ->where('faculty_id', $studentFaculty['id']);
                            if (! empty($studentFaculty['name'])) {
                                $orgQ->orWhereRaw('LOWER(name) = ?', [strtolower($studentFaculty['name'])]);
                            }
                        });
                });
            }
        }

        if (! empty($filters['q'])) {
            $term = '%' . addcslashes($filters['q'], '%_') . '%';
            $query->where(fn ($q) => $q->where('title', 'like', $term)->orWhere('description', 'like', $term));
        }

        if (! empty($filters['category'])) {
            $query->whereHas('eventType.category', fn ($q) => $q->where('slug', $filters['category']));
        }

        if (! empty($filters['event_type'])) {
            $slug = strtolower(trim($filters['event_type']));
            $isSemproFilter = in_array($slug, ['sempro', 'seminar-proposal', 'proposal-seminar'], true);

            $query->whereHas('eventType', function ($q) use ($slug, $isSemproFilter) {
                if ($isSemproFilter) {
                    $this->applySemproTypeFilter($q);
                } else {
                    $q->where('slug', $slug);
                }
            });
        }

        if (! empty($filters['organization'])) {
            $query->whereHas('organization', fn ($q) => $q->where('slug', $filters['organization'])->where('is_active', true));
        }

        if (! empty($filters['location'])) {
            $term = '%' . addcslashes($filters['location'], '%_') . '%';
            $query->where(fn ($q) => $q->where('venue_name', 'like', $term)->orWhere('venue_address', 'like', $term));
        }

        if (! empty($filters['location_mode'])) {
            $query->where('location_mode', $filters['location_mode']);
        }

        if (! empty($filters['from'])) {
            $fromUtc = Carbon::parse($filters['from'], 'Asia/Makassar')->startOfDay()->utc();
            $query->where('start_at', '>=', $fromUtc);
        }

        if (! empty($filters['to'])) {
            $toUtc = Carbon::parse($filters['to'], 'Asia/Makassar')->endOfDay()->utc();
            $query->where('start_at', '<=', $toUtc);
        }

        $period = $filters['period'] ?? 'all';
        if ($period === 'upcoming') {
            $query->where('start_at', '>=', now('UTC'))->orderBy('start_at')->orderBy('id');
        } elseif ($period === 'past') {
            $query->where('start_at', '<', now('UTC'))->orderByDesc('start_at')->orderByDesc('id');
        } else {
            $nowUtc = now('UTC')->format('Y-m-d H:i:s');
            $query->orderByRaw('CASE WHEN start_at >= ? THEN 0 ELSE 1 END ASC', [$nowUtc])
                ->orderByDesc('start_at')
                ->orderByDesc('id');
        }

        return EventResource::collection($query->paginate($filters['per_page'] ?? 12)->withQueryString());
    }

    public function show(Request $request, string $slug)
    {
        $event = Event::query()
            ->where('slug', $slug)
            ->with(['organization', 'eventType.category', 'media'])
            ->withCount(['registrations as active_registrations_count' => fn ($q) => $q->where('status', 'active')])
            ->first();

        if (! $event) {
            return response()->json([
                'message' => 'Event tidak ditemukan.',
            ], 404);
        }

        $user = $request->user('sanctum') ?? $request->user('web') ?? $request->user();

        // Keep the detail visibility rule identical to the public listing query.
        // Query the persisted organization state instead of relying on a loaded
        // relationship attribute when deciding whether guests may view the event.
        $isPubliclyVisible = Event::query()
            ->whereKey($event->getKey())
            ->where('publication_status', 'published')
            ->whereHas('organization', fn ($query) => $query->where('is_active', true))
            ->exists();

        if (! $isPubliclyVisible) {
            $canPreview = false;

            if ($user) {
                if ($user->isSuperAdmin()) {
                    $canPreview = true;
                } elseif ($user->managesOrganization((int) $event->organization_id)) {
                    $canPreview = true;
                } else {
                    $canPreview = $user->roleAssignments()
                        ->whereNull('revoked_at')
                        ->where('organization_id', $event->organization_id)
                        ->whereHas('role', fn ($q) => $q->whereIn('slug', ['event_admin', 'lecturer']))
                        ->exists();
                }
            }

            if (! $canPreview) {
                Log::warning('public_event_visibility_denied', [
                    'event_id' => $event->getKey(),
                    'slug' => $event->slug,
                    'publication_status' => $event->getRawOriginal('publication_status'),
                    'organization_id' => $event->organization_id,
                    'organization_exists' => $event->organization !== null,
                    'organization_is_active_raw' => $event->organization?->getRawOriginal('is_active'),
                ]);

                return response()->json([
                    'message' => 'Event ini belum dipublikasikan atau tidak tersedia untuk publik.',
                ], 404);
            }
        }

        // Kunci akses detail Sempro lintas fakultas untuk mahasiswa
        if (
            $user
            && $this->isSemproEvent($event)
            && ! $user->isSuperAdmin()
            && ! $user->hasActiveRole('lecturer')
            && ! $user->hasActiveRole('event_admin')
        ) {
            $studentFaculty = $this->resolveStudentFaculty($user);
            $eventFaculty = $this->resolveEventFaculty($event);

            if ($studentFaculty && $eventFaculty && $studentFaculty['id'] !== $eventFaculty['id']) {
                return response()->json([
                    'message' => "Jadwal Seminar Proposal ini khusus untuk mahasiswa {$eventFaculty['name']}.",
                ], 403);
            }
        }

        return new EventResource($event);
    }
}