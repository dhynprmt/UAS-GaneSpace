<?php

namespace App\Http\Controllers\Api\Master;

use App\Http\Controllers\Controller;
use App\Services\AuditRecorder;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class SecurityMonitoringController extends Controller
{
    public function index(): JsonResponse
    {
        $nameCol = Schema::hasColumn('users', 'name') ? 'users.name' : 'users.full_name';
        $logs = collect();

        // 1. Ambil riwayat edit & aktivitas dari audit_logs
        if (Schema::hasTable('audit_logs')) {
            $auditRows = DB::table('audit_logs')
                ->leftJoin('users', 'users.id', '=', 'audit_logs.actor_user_id')
                ->leftJoin('organizations', 'organizations.id', '=', 'audit_logs.organization_id')
                ->select(
                    'audit_logs.*',
                    DB::raw("{$nameCol} as actor_name"),
                    'users.email as actor_email',
                    'organizations.name as organization_name'
                )
                ->orderByDesc('audit_logs.id')
                ->limit(200)
                ->get();

            foreach ($auditRows as $row) {
                $action = (string) ($row->action ?? 'unknown');
                $category = $this->categorizeAction($action);
                $oldValues = json_decode((string) ($row->old_values ?? '{}'), true) ?: [];
                $newValues = json_decode((string) ($row->new_values ?? '{}'), true) ?: [];

                $logs->push([
                    'id' => 'audit-' . $row->id,
                    'source' => 'audit',
                    'actor' => $row->actor_name ?: ($row->actor_email ?: 'Sistem'),
                    'actor_email' => $row->actor_email,
                    'actor_user_id' => $row->actor_user_id,
                    'action' => $action,
                    'category' => $category,
                    'severity' => $this->actionSeverity($action),
                    'target' => $this->formatTarget($row->subject_type, $row->subject_id, $row->organization_name, $newValues),
                    'old_values' => $oldValues,
                    'new_values' => $newValues,
                    'ip_address' => $row->ip_address ?: '-',
                    'device' => $this->parseUserAgent((string) ($row->user_agent ?? '')),
                    'user_agent' => (string) ($row->user_agent ?? ''),
                    'created_at' => $row->created_at,
                ]);
            }
        }

        // 2. Gabungkan dengan security_events jika tabel tersedia
        if (Schema::hasTable('security_events')) {
            $secQuery = DB::table('security_events')
                ->leftJoin('users', 'users.id', '=', 'security_events.user_id')
                ->select('security_events.*', DB::raw("{$nameCol} as actor_name"), 'users.email as actor_email')
                ->orderByDesc('security_events.id')
                ->limit(100)
                ->get();

            foreach ($secQuery as $ev) {
                $evType = $ev->event_type ?? $ev->type ?? $ev->action ?? 'security.event';
                $rawMeta = $ev->metadata ?? $ev->context ?? $ev->details ?? '{}';
                $meta = is_string($rawMeta) ? (json_decode($rawMeta, true) ?: ['detail' => $rawMeta]) : [];

                $logs->push([
                    'id' => 'sec-' . $ev->id,
                    'source' => 'security',
                    'actor' => $ev->actor_name ?: ($ev->actor_email ?: ($ev->email ?? 'Guest / Tidak Dikenal')),
                    'actor_email' => $ev->actor_email ?? ($ev->email ?? null),
                    'actor_user_id' => $ev->user_id ?? null,
                    'action' => (string) $evType,
                    'category' => 'security',
                    'severity' => strtolower((string) ($ev->severity ?? 'medium')),
                    'target' => $ev->message ?? $ev->description ?? ('Event keamanan: ' . $evType),
                    'old_values' => [],
                    'new_values' => $meta,
                    'ip_address' => $ev->ip_address ?? '-',
                    'device' => $this->parseUserAgent((string) ($ev->user_agent ?? '')),
                    'user_agent' => (string) ($ev->user_agent ?? ''),
                    'created_at' => $ev->created_at,
                ]);
            }
        }

        $sortedLogs = $logs
            ->sortByDesc(fn ($item) => strtotime((string) ($item['created_at'] ?? '')) ?: 0)
            ->values();

        // 3. Jalankan deteksi pergerakan mencurigakan otomatis
        $alerts = $this->detectSuspiciousMovements($nameCol);

        $since24h = now('UTC')->subHours(24);
        $activeEditors24h = Schema::hasTable('audit_logs')
            ? DB::table('audit_logs')
                ->where('created_at', '>=', $since24h)
                ->whereNotNull('actor_user_id')
                ->distinct('actor_user_id')
                ->count('actor_user_id')
            : 0;

        return response()->json([
            'data' => $sortedLogs,
            'alerts' => $alerts,
            'stats' => [
                'total_logs' => $sortedLogs->count(),
                'high_alerts' => collect($alerts)->where('severity', 'high')->count(),
                'medium_alerts' => collect($alerts)->where('severity', 'medium')->count(),
                'active_editors_24h' => $activeEditors24h,
            ],
        ]);
    }

    public function sessions(Request $request): JsonResponse
    {
        $nameCol = Schema::hasColumn('users', 'name') ? 'users.name' : 'users.full_name';
        $currentSessionId = $request->hasSession() && $request->session()->isStarted()
            ? $request->session()->getId()
            : null;

        $sessionsList = collect();

        // Ambil peran utama tiap user
        $rolesByUser = DB::table('user_roles')
            ->join('roles', 'roles.id', '=', 'user_roles.role_id')
            ->when(Schema::hasColumn('user_roles', 'revoked_at'), fn ($q) => $q->whereNull('user_roles.revoked_at'))
            ->select('user_roles.user_id', 'roles.slug')
            ->get()
            ->groupBy('user_id')
            ->map(function ($rows) {
                $slugs = $rows->pluck('slug')->all();
                foreach (['super_admin', 'lecturer', 'event_admin', 'student'] as $priority) {
                    if (in_array($priority,$slugs, true)) {
                        return $priority;
                    }
                }
                return $slugs[0] ?? 'user';
            });

        // Hitung burst edit 15 menit terakhir per user untuk menandai sesi mencurigakan
        $burstUsers = Schema::hasTable('audit_logs')
            ? DB::table('audit_logs')
                ->where('created_at', '>=', now('UTC')->subMinutes(15))
                ->whereNotNull('actor_user_id')
                ->select('actor_user_id', DB::raw('COUNT(*) as total'))
                ->groupBy('actor_user_id')
                ->havingRaw('COUNT(*) >= ?', [8])
                ->pluck('total', 'actor_user_id')
            : collect();

        // 1. Baca dari tabel sessions Laravel
        if (Schema::hasTable('sessions')) {
            $rawSessions = DB::table('sessions')
                ->join('users', 'users.id', '=', 'sessions.user_id')
                ->whereNotNull('sessions.user_id')
                ->select(
                    'sessions.id',
                    'sessions.user_id',
                    'sessions.ip_address',
                    'sessions.user_agent',
                    'sessions.last_activity',
                    DB::raw("{$nameCol} as user_name"),
                    'users.email as user_email'
                )
                ->orderByDesc('sessions.last_activity')
                ->get();

            $ipsPerUser =$rawSessions->groupBy('user_id')->map(fn ($g) =>$g->pluck('ip_address')->filter()->unique()->count());

            foreach ($rawSessions as $sess) {$sessionHash = hash('sha256', (string) $sess->id);$recentEdit = null;
                $editsCount = 0;

                if (Schema::hasTable('audit_logs')) {
                    $sessionEdits = DB::table('audit_logs')
                        ->where('session_reference_hash', $sessionHash)
                        ->orderByDesc('id');
                    $editsCount = (clone$sessionEdits)->count();
                    $recentEdit = (clone$sessionEdits)->first();

                    if ($editsCount === 0) {$fallbackEdits = DB::table('audit_logs')
                            ->where('actor_user_id', $sess->user_id)
                            ->where('created_at', '>=', now('UTC')->subHours(24))
                            ->orderByDesc('id');
                        $editsCount = (clone$fallbackEdits)->count();
                        $recentEdit = (clone$fallbackEdits)->first();
                    }
                }

                $reasons = [];
                if (($ipsPerUser[$sess->user_id] ?? 0) >= 2) {$reasons[] = 'Login bersamaan dari beberapa alamat IP berbeda.';
                }
                if (isset($burstUsers[$sess->user_id])) {$reasons[] = "Aktivitas edit tinggi ({$burstUsers[$sess->user_id]} aksi dalam 15 menit).";
                }

                $sessionsList->push([
                    'id' => (string) $sess->id,
                    'session_type' => 'web',
                    'user_id' => $sess->user_id,
                    'user_name' => $sess->user_name,
                    'user_email' => $sess->user_email,
                    'role' => $rolesByUser[$sess->user_id] ?? 'user',
                    'ip_address' => $sess->ip_address ?: '-',
                    'device' => $this->parseUserAgent((string) ($sess->user_agent ?? '')),
                    'location' => $this->ipLabel((string) ($sess->ip_address ?? '')),
                    'last_active' => Carbon::createFromTimestamp((int) $sess->last_activity, 'UTC')->toIso8601String(),
                    'is_current' => $currentSessionId !== null && hash_equals($currentSessionId, (string)$sess->id),
                    'is_suspicious' => count($reasons) > 0,
                    'suspicious_reasons' =>$reasons,
                    'edits_count' => $editsCount,
                    'last_edit_action' => $recentEdit?->action ?? null,
                    'last_edit_at' => $recentEdit?->created_at ?? null,
                ]);
            }
        }

        // 2. Tambahkan personal_access_tokens (Sanctum Bearer) jika ada
        if (Schema::hasTable('personal_access_tokens')) {
            $tokens = DB::table('personal_access_tokens')
                ->join('users', 'users.id', '=', 'personal_access_tokens.tokenable_id')
                ->select(
                    'personal_access_tokens.id',
                    'personal_access_tokens.tokenable_id as user_id',
                    'personal_access_tokens.name as token_name',
                    'personal_access_tokens.last_used_at',
                    'personal_access_tokens.created_at',
                    DB::raw("{$nameCol} as user_name"),
                    'users.email as user_email'
                )
                ->orderByDesc('personal_access_tokens.last_used_at')
                ->limit(50)
                ->get();

            foreach ($tokens as $tk) {$sessionsList->push([
                    'id' => 'pat-' . $tk->id,
                    'session_type' => 'token',
                    'user_id' => $tk->user_id,
                    'user_name' => $tk->user_name,
                    'user_email' => $tk->user_email,
                    'role' => $rolesByUser[$tk->user_id] ?? 'user',
                    'ip_address' => '-',
                    'device' => 'API Token: ' . ($tk->token_name ?: 'Sanctum'),
                    'location' => 'API Access',
                    'last_active' => $tk->last_used_at ?: $tk->created_at,
                    'is_current' => false,
                    'is_suspicious' => isset($burstUsers[$tk->user_id]),
                    'suspicious_reasons' => isset($burstUsers[$tk->user_id])
                        ? ["Aktivitas edit tinggi ({$burstUsers[$tk->user_id]} aksi dalam 15 menit)."]
                        : [],
                    'edits_count' => 0,
                    'last_edit_action' => null,
                    'last_edit_at' => null,
                ]);
            }
        }

        return response()->json([
            'data' => $sessionsList->values(),
        ]);
    }

    public function revokeSession(Request $request, string $sessionId, AuditRecorder$audit): JsonResponse
    {
        $currentSessionId = $request->hasSession() &&$request->session()->isStarted()
            ? $request->session()->getId()
            : null;

        if ($currentSessionId !== null && hash_equals($currentSessionId,$sessionId)) {
            return response()->json(['message' => 'Tidak dapat memutus sesi Anda sendiri yang sedang aktif.'], 422);
        }

        $deleted = 0;
        if (str_starts_with($sessionId, 'pat-') && Schema::hasTable('personal_access_tokens')) {
            $tokenId = (int) substr($sessionId, 4);
            $deleted = DB::table('personal_access_tokens')->where('id',$tokenId)->delete();
        } elseif (Schema::hasTable('sessions')) {
            $deleted = DB::table('sessions')->where('id',$sessionId)->delete();
        }

        if ($deleted === 0) {
            return response()->json(['message' => 'Sesi tidak ditemukan atau sudah berakhir.'], 404);
        }

        $audit->record(
            $request->user(),$request,
            'security.session.revoke',
            'Session',
            null,
            ['session_ref' => substr(hash('sha256', $sessionId), 0, 12)],
            ['revoked' => true]
        );

        return response()->json(['message' => 'Sesi berhasil diputus secara paksa.']);
    }

    private function detectSuspiciousMovements(string $nameCol): array
    {
        $alerts = [];

        if (Schema::hasTable('audit_logs')) {
            // Deteksi 1: Burst activity (>= 8 edit/aksi dalam 15 menit)
            $bursts = DB::table('audit_logs')
                ->leftJoin('users', 'users.id', '=', 'audit_logs.actor_user_id')
                ->where('audit_logs.created_at', '>=', now('UTC')->subMinutes(15))
                ->whereNotNull('audit_logs.actor_user_id')
                ->select(
                    'audit_logs.actor_user_id',
                    DB::raw("{$nameCol} as actor_name"),
                    'users.email as actor_email',
                    DB::raw('COUNT(*) as action_count'),
                    DB::raw('MAX(audit_logs.created_at) as last_at')
                )
                ->groupBy('audit_logs.actor_user_id', $nameCol, 'users.email')
                ->havingRaw('COUNT(*) >= ?', [8])
                ->get();

            foreach ($bursts as $b) {$alerts[] = [
                    'id' => 'burst-' . $b->actor_user_id,
                    'severity' => 'high',
                    'type' => 'Aktivitas Edit Massal',
                    'actor' => $b->actor_name ?: $b->actor_email,
                    'description' => "Melakukan {$b->action_count} perubahan data dalam 15 menit terakhir. Periksa apakah terjadi penyalahgunaan akun atau skrip otomatis.",
                    'detected_at' => $b->last_at,
                ];
            }

            // Deteksi 2: Satu akun mengakses dari >= 2 IP berbeda dalam 1 jam terakhir
            $multiIps = DB::table('audit_logs')
                ->leftJoin('users', 'users.id', '=', 'audit_logs.actor_user_id')
                ->where('audit_logs.created_at', '>=', now('UTC')->subHour())
                ->whereNotNull('audit_logs.actor_user_id')
                ->whereNotNull('audit_logs.ip_address')
                ->select(
                    'audit_logs.actor_user_id',
                    DB::raw("{$nameCol} as actor_name"),
                    'users.email as actor_email',
                    DB::raw('COUNT(DISTINCT audit_logs.ip_address) as ip_count'),
                    DB::raw('MAX(audit_logs.created_at) as last_at')
                )
                ->groupBy('audit_logs.actor_user_id', $nameCol, 'users.email')
                ->havingRaw('COUNT(DISTINCT audit_logs.ip_address) >= ?', [2])
                ->get();

            foreach ($multiIps as $m) {$alerts[] = [
                    'id' => 'multi-ip-' . $m->actor_user_id,
                    'severity' => 'high',
                    'type' => 'Akses Multi-IP Mencurigakan',
                    'actor' => $m->actor_name ?: $m->actor_email,
                    'description' => "Akun aktif melakukan perubahan dari {$m->ip_count} alamat IP berbeda dalam 1 jam terakhir.",
                    'detected_at' => $m->last_at,
                ];
            }

            // Deteksi 3: Aksi sensitif (hapus / cabut peran / moderasi cancel) dalam 24 jam terakhir
            $sensitive = DB::table('audit_logs')
                ->leftJoin('users', 'users.id', '=', 'audit_logs.actor_user_id')
                ->where('audit_logs.created_at', '>=', now('UTC')->subHours(24))
                ->where(function ($q) {$q->where('audit_logs.action', 'like', '%delete%')
                        ->orWhere('audit_logs.action', 'like', '%revoke%')
                        ->orWhere('audit_logs.action', 'like', '%cancel%');
                })
                ->select(
                    'audit_logs.id',
                    'audit_logs.action',
                    'audit_logs.ip_address',
                    'audit_logs.created_at',
                    DB::raw("{$nameCol} as actor_name"),
                    'users.email as actor_email'
                )
                ->orderByDesc('audit_logs.id')
                ->limit(5)
                ->get();

            foreach ($sensitive as $s) {$alerts[] = [
                    'id' => 'sensitive-' . $s->id,
                    'severity' => 'medium',
                    'type' => 'Tindakan Sensitif Terdeteksi',
                    'actor' => $s->actor_name ?: ($s->actor_email ?: 'Sistem'),
                    'description' => "Menjalankan aksi sensitif \"{$s->action}\" dari IP {$s->ip_address}.",
                    'detected_at' => $s->created_at,
                ];
            }
        }

        // Deteksi 4: Percobaan login gagal berulang di security_events
        if (Schema::hasTable('security_events')) {
            $typeCol = Schema::hasColumn('security_events', 'event_type')
                ? 'event_type'
                : (Schema::hasColumn('security_events', 'type') ? 'type' : null);

            if ($typeCol && Schema::hasColumn('security_events', 'ip_address')) {$failedLogins = DB::table('security_events')
                    ->where('created_at', '>=', now('UTC')->subMinutes(30))
                    ->where($typeCol, 'like', '%fail%')
                    ->select('ip_address', DB::raw('COUNT(*) as attempts'), DB::raw('MAX(created_at) as last_at'))
                    ->groupBy('ip_address')
                    ->havingRaw('COUNT(*) >= ?', [4])
                    ->get();

                foreach ($failedLogins as $f) {$alerts[] = [
                        'id' => 'brute-' . md5((string) $f->ip_address),
                        'severity' => 'high',
                        'type' => 'Indikasi Brute Force Login',
                        'actor' => 'IP ' . ($f->ip_address ?: 'Tidak Dikenal'),
                        'description' => "Tercatat {$f->attempts} percobaan login gagal dalam 30 menit terakhir dari IP ini.",
                        'detected_at' => $f->last_at,
                    ];
                }
            }
        }

        return $alerts;
    }

    private function categorizeAction(string $action): string
    {
        $a = strtolower($action);
        if (str_contains($a, 'security') || str_contains($a, 'role') || str_contains($a, 'session') || str_contains($a, 'login') || str_contains($a, 'password')) {
            return 'security';
        }
        if (str_contains($a, 'verif') || str_contains($a, 'student')) {
            return 'verification';
        }
        return 'event';
    }

    private function actionSeverity(string $action): string
    {
        $a = strtolower($action);
        if (str_contains($a, 'revoke') || str_contains($a, 'delete') || str_contains($a, 'cancel') || str_contains($a, 'fail')) {
            return 'high';
        }
        if (str_contains($a, 'assign') || str_contains($a, 'moderate') || str_contains($a, 'unpublish')) {
            return 'medium';
        }
        return 'low';
    }

    private function formatTarget(?string $subjectType, ?int $subjectId, ?string $orgName, array$newValues): string
    {
        $shortType =$subjectType ? class_basename($subjectType) : 'Sistem';$detail = $newValues['title'] ?? $newValues['name'] ?? $newValues['email'] ?? $newValues['role'] ?? null;

        $parts = [$shortType . ($subjectId ? " #{$subjectId}" : '')];
        if ($detail) {
            $parts[] = (string)$detail;
        }
        if ($orgName) {
            $parts[] = "Unit: {$orgName}";
        }
        return implode(' | ', $parts);
    }

    private function parseUserAgent(string $ua): string
    {
        if ($ua === '') {
            return 'Perangkat Tidak Dikenal';
        }$browser = 'Browser';
        if (str_contains($ua, 'Edg'))$browser = 'Microsoft Edge';
        elseif (str_contains($ua, 'Chrome'))$browser = 'Google Chrome';
        elseif (str_contains($ua, 'Firefox'))$browser = 'Mozilla Firefox';
        elseif (str_contains($ua, 'Safari'))$browser = 'Safari';

        $os = 'OS';
        if (str_contains($ua, 'Windows'))$os = 'Windows';
        elseif (str_contains($ua, 'Android'))$os = 'Android';
        elseif (str_contains($ua, 'iPhone') || str_contains($ua, 'iPad'))$os = 'iOS';
        elseif (str_contains($ua, 'Mac OS'))$os = 'macOS';
        elseif (str_contains($ua, 'Linux'))$os = 'Linux';

        return "{$browser} di {$os}";
    }

    private function ipLabel(string $ip): string
    {
        if ($ip === '127.0.0.1' || $ip === '::1') {
            return 'Jaringan Lokal (Localhost)';
        }
        return 'Jaringan Eksternal / Kampus';
    }
}