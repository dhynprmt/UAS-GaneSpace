<?php

namespace App\Http\Resources;

use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class EventResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $eventType = $this->eventType;
        $category = $eventType?->category;
        $organization = $this->organization;
        $media = $this->media ?? collect();

        $poster = $media->firstWhere('media_kind', 'poster');
        $gallery = $media
            ->where('media_kind', 'gallery')
            ->sortBy(fn ($item) => [$item->sort_order ?? 0, $item->id ?? 0])
            ->values();

        $activeCount = (int) ($this->active_registrations_count ?? 0);

        return [
            'id' => $this->id,
            'slug' => $this->slug,
            'title' => $this->title,
            'description' => $this->description,
            'objectives' => $this->objectives,
            'topics' => $this->topics,
            'participant_requirements' => $this->participant_requirements,
            'publication_status' => $this->publication_status,
            'published_at' => $this->formatWitaIso($this->published_at),
            'is_featured' => (bool) ($this->is_featured ?? false),
            'has_skp' => (bool) ($this->has_skp ?? false),
            'skp_points' => (int) ($this->skp_points ?? 0),
            'cancelled' => $this->cancelled_at !== null,
            'cancellation' => $this->cancelled_at ? [
                'cancelled_at' => $this->formatWitaIso($this->cancelled_at),
                'reason' => $this->cancellation_reason ?? null,
            ] : null,
            'category' => $category ? [
                'id' => $category->id,
                'slug' => $category->slug,
                'name' => $category->name,
            ] : null,
            'event_type' => $eventType ? [
                'id' => $eventType->id,
                'slug' => $eventType->slug,
                'name' => $eventType->name,
            ] : null,
            'organization' => $organization ? [
                'id' => $organization->id,
                'slug' => $organization->slug,
                'name' => $organization->name,
                'organization_type' => $organization->organization_type,
            ] : null,
            'schedule' => [
                'start_at' => $this->formatWitaIso($this->start_at),
                'end_at' => $this->formatWitaIso($this->end_at),
                'timezone' => 'Asia/Makassar',
            ],
            'location' => [
                'mode' => $this->location_mode,
                'venue_name' => $this->venue_name,
                'venue_address' => $this->venue_address,
            ],
            'registration' => [
                'status' => $this->resolveRegistrationStatus($category?->slug, $activeCount),
                'capacity' => $this->capacity !== null ? (int) $this->capacity : null,
                'active_count' => $activeCount,
                'opens_at' => $this->formatWitaIso($this->registration_opens_at),
                'closes_at' => $this->formatWitaIso($this->registration_closes_at),
                'external_url' => $this->external_registration_url,
            ],
            'contact' => [
                'name' => $this->contact_name,
                'email' => $this->contact_email,
                'phone' => $this->contact_phone,
            ],
            'poster' => $poster ? new EventMediaResource($poster) : null,
            'gallery' => EventMediaResource::collection($gallery),
            'created_at' => $this->formatWitaIso($this->created_at),
            'updated_at' => $this->formatWitaIso($this->updated_at),
        ];
    }

    private function resolveRegistrationStatus(?string $categorySlug, int $activeCount): string
    {
        if ($this->cancelled_at !== null) {
            return 'cancelled';
        }

        $now = now('UTC');
        $endAt = $this->toUtcCarbon($this->end_at);

        if ($endAt && $now->gt($endAt)) {
            return 'closed';
        }

        if ($categorySlug === 'non-academic') {
            return 'open';
        }

        $opensAt = $this->toUtcCarbon($this->registration_opens_at);
        $closesAt = $this->toUtcCarbon($this->registration_closes_at);

        if ($opensAt && $now->lt($opensAt)) {
            return 'upcoming';
        }

        if ($closesAt && $now->gt($closesAt)) {
            return 'closed';
        }

        if ($this->capacity !== null && $activeCount >= (int) $this->capacity) {
            return 'full';
        }

        return 'open';
    }

    private function toUtcCarbon(mixed $value): ?Carbon
    {
        if (empty($value)) {
            return null;
        }

        return $value instanceof Carbon
            ? $value->copy()->timezone('UTC')
            : Carbon::parse((string) $value, 'UTC');
    }

    private function formatWitaIso(mixed $value): ?string
    {
        $dt = $this->toUtcCarbon($value);

        return $dt?->timezone('Asia/Makassar')->toIso8601String();
    }
}