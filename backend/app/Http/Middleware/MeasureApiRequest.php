<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

final class MeasureApiRequest
{
    private int $count = 0;
    private float $dbMs = 0;
    private float $maxQueryMs = 0;

    public function record(QueryExecuted $query): void
    {
        ++$this->count;
        $this->dbMs += $query->time;
        $this->maxQueryMs = max($this->maxQueryMs, $query->time);
    }

    public function handle(Request $request, Closure $next): Response
    {
        $threshold = (int) config('ueis.slow_request_ms');
        if ($threshold <= 0 || ! $request->is('api/*')) {
            return $next($request);
        }

        $start = hrtime(true);
        $id = $request->header('X-Request-ID');
        if (! Str::isUuid((string) $id)) {
            $id = (string) Str::uuid();
        }
        $request->attributes->set(self::class, $this);
        $request->attributes->set('api_request_id', $id);
        $write = $request->isMethod('POST') && $request->is('api/admin/events', 'api/admin/events/*/media');
        if ($write) {
            Log::info('event_write_started', ['request_id' => $id, 'method' => 'POST',
                'route' => $request->is('api/admin/events') ? 'api/admin/events' : 'api/admin/events/{event}/media']);
        }

        try {
            $response = $next($request);
            $response->headers->set('X-Request-ID', $id);
            $duration = (hrtime(true) - $start) / 1e6;
            $slow = $duration >= $threshold;
            if ($slow || $write || $response->getStatusCode() >= 500) {
                Log::log($slow || $response->getStatusCode() >= 500 ? 'warning' : 'info', 'api_request_finished', [
                    'request_id' => $id, 'method' => $request->method(), 'route' => $request->route()?->uri(),
                    'status' => $response->getStatusCode(), 'duration_ms' => round($duration, 1),
                    'query_count' => $this->count, 'db_ms' => round($this->dbMs, 1),
                    'max_query_ms' => round($this->maxQueryMs, 1),
                ]);
            }
            return $response;
        } finally {
            $request->attributes->remove(self::class);
        }
    }
}
