<?php

namespace App\Http\Controllers\Api\Ai;

use App\Http\Controllers\Controller;
use App\Models\Event;
use App\Models\User;
use App\Services\GeminiService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

class GaneAiController extends Controller
{
    private function messageSchema(): array
    {
        $convCol = Schema::hasColumn('ai_messages', 'conversation_id')
            ? 'conversation_id'
            : (Schema::hasColumn('ai_messages', 'ai_conversation_id') ? 'ai_conversation_id' : 'conversation_id');

        $senderCol = Schema::hasColumn('ai_messages', 'sender_role')
            ? 'sender_role'
            : (Schema::hasColumn('ai_messages', 'role')
                ? 'role'
                : (Schema::hasColumn('ai_messages', 'sender') ? 'sender' : 'sender_role'));

        $contentCol = Schema::hasColumn('ai_messages', 'content')
            ? 'content'
            : (Schema::hasColumn('ai_messages', 'body')
                ? 'body'
                : (Schema::hasColumn('ai_messages', 'message') ? 'message' : 'content'));

        return [$convCol, $senderCol, $contentCol];
    }

    private function formatWita(mixed $dateTime): string
    {
        if (empty($dateTime)) {
            return '-';
        }
        try {
            $dt = $dateTime instanceof Carbon
                ? $dateTime->copy()
                : Carbon::parse((string) $dateTime, 'UTC');

            return $dt->setTimezone('Asia/Makassar')->format('d M Y, H:i') . ' WITA';
        } catch (\Throwable) {
            return (string) $dateTime;
        }
    }

    private function extractPosterAttachment(Event $event): ?array
    {
        $posterModel = $event->media->firstWhere('media_kind', 'poster');
        if (! $posterModel || $posterModel->storage_disk !== 'public' || empty($posterModel->file_path)) {
            return null;
        }

        $disk = Storage::disk('public');
        if (! $disk->exists($posterModel->file_path)) {
            return null;
        }

        $size = (int) ($disk->size($posterModel->file_path) ?: 0);
        if ($size <= 0 || $size > 4_500_000) {
            return null;
        }

        $mime = strtolower((string) ($posterModel->mime_type ?: $disk->mimeType($posterModel->file_path) ?: 'image/jpeg'));
        $allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
        if (! in_array($mime, $allowedMimes, true)) {
            return null;
        }
        if ($mime === 'image/jpg') {
            $mime = 'image/jpeg';
        }

        $bytes = $disk->get($posterModel->file_path);
        if ($bytes === null || $bytes === '') {
            return null;
        }

        return [
            'mime_type' => $mime,
            'data' => base64_encode($bytes),
        ];
    }

    private function normalizeBulletList(mixed $value): array
    {
        if (is_array($value)) {
            return collect($value)
                ->map(fn ($item) => trim((string) $item))
                ->filter()
                ->values()
                ->all();
        }
        if (is_string($value) && trim($value) !== '') {
            return collect(preg_split('/\r?\n|;\s*/', trim($value)) ?: [])
                ->map(fn ($item) => trim(ltrim((string) $item, "-*• \t")))
                ->filter()
                ->values()
                ->all();
        }
        return [];
    }

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        [$convCol, $senderCol, $contentCol] = $this->messageSchema();
        $hasPinned = Schema::hasColumn('ai_conversations', 'is_pinned');

        $query = DB::table('ai_conversations')
            ->where('student_user_id', $user->id);

        if ($hasPinned) {
            $query->orderByDesc('is_pinned');
        }

        $conversations = $query
            ->orderByDesc('updated_at')
            ->orderByDesc('id')
            ->limit(40)
            ->get();

        $convIds = $conversations->pluck('id')->all();
        $messagesByConv = empty($convIds)
            ? collect()
            : DB::table('ai_messages')
                ->whereIn($convCol, $convIds)
                ->orderBy('id')
                ->get()
                ->groupBy($convCol);

        $data = $conversations->map(function ($conv) use ($messagesByConv, $senderCol, $contentCol, $hasPinned) {
            $msgs = ($messagesByConv[$conv->id] ?? collect())->map(fn ($m) => [
                'id' => $m->id,
                'sender' => in_array(strtolower((string) $m->{$senderCol}), ['user', 'student'], true) ? 'user' : 'assistant',
                'content' => (string) $m->{$contentCol},
                'created_at' => $m->created_at,
            ])->values();

            return [
                'id' => $conv->id,
                'event_id' => $conv->event_id,
                'title' => $conv->title ?: 'Percakapan Baru',
                'is_pinned' => $hasPinned ? (bool) ($conv->is_pinned ?? false) : false,
                'updated_at' => $conv->updated_at ?: $conv->created_at,
                'messages' => $msgs,
            ];
        })->values();

        return response()->json(['data' => $data]);
    }

    public function store(Request $request, ?Event $event = null): JsonResponse
    {
        $data = $request->validate([
            'title' => ['nullable', 'string', 'max:180'],
        ]);

        $now = now('UTC');
        $title = trim((string) ($data['title'] ?? ($event ? $event->title : 'Percakapan Baru'))) ?: 'Percakapan Baru';

        $insert = [
            'student_user_id' => $request->user()->id,
            'event_id' => $event?->id,
            'title' => $title,
            'created_at' => $now,
            'updated_at' => $now,
        ];

        if (Schema::hasColumn('ai_conversations', 'is_pinned')) {
            $insert['is_pinned'] = false;
        }

        $id = DB::table('ai_conversations')->insertGetId($insert);

        return response()->json([
            'data' => [
                'id' => $id,
                'event_id' => $event?->id,
                'title' => $title,
                'is_pinned' => false,
                'updated_at' => $now->toIso8601String(),
                'messages' => [],
            ],
        ], 201);
    }

    public function update(Request $request, int $conversationId): JsonResponse
    {
        $validated = $request->validate([
            'title' => ['sometimes', 'required', 'string', 'min:1', 'max:180'],
            'is_pinned' => ['sometimes', 'boolean'],
        ]);

        $userId = $request->user()->id;
        $conv = DB::table('ai_conversations')
            ->where('id', $conversationId)
            ->where('student_user_id', $userId)
            ->first();

        if (! $conv) {
            return response()->json(['message' => 'Percakapan tidak ditemukan.'], 404);
        }

        $hasPinned = Schema::hasColumn('ai_conversations', 'is_pinned');
        if (array_key_exists('is_pinned', $validated) && ! $hasPinned) {
            return response()->json(['message' => 'Kolom pin belum tersedia. Jalankan php artisan migrate terlebih dahulu.'], 422);
        }

        $updates = [];
        if (array_key_exists('title', $validated)) {
            $updates['title'] = trim($validated['title']);
        }
        if (array_key_exists('is_pinned', $validated)) {
            $updates['is_pinned'] = (bool) $validated['is_pinned'];
        }

        if (! empty($updates)) {
            $updates['updated_at'] = now('UTC');
            DB::table('ai_conversations')
                ->where('id', $conversationId)
                ->where('student_user_id', $userId)
                ->update($updates);
        }

        $fresh = DB::table('ai_conversations')->where('id', $conversationId)->first();

        return response()->json([
            'message' => 'Percakapan diperbarui.',
            'data' => [
                'id' => $fresh->id,
                'title' => $fresh->title,
                'is_pinned' => $hasPinned ? (bool) ($fresh->is_pinned ?? false) : false,
                'updated_at' => $fresh->updated_at,
            ],
        ]);
    }

    public function sendMessage(Request $request, int $conversationId, GeminiService $gemini): JsonResponse
    {
        $validated = $request->validate([
            'message' => ['required', 'string', 'min:1', 'max:2000'],
        ]);

        $user = $request->user();
        $conv = DB::table('ai_conversations')
            ->where('id', $conversationId)
            ->where('student_user_id', $user->id)
            ->first();

        if (! $conv) {
            return response()->json(['message' => 'Percakapan tidak ditemukan.'], 404);
        }

        [$convCol, $senderCol, $contentCol] = $this->messageSchema();

        $userText = trim($validated['message']);
        $now = now('UTC');

        $userMsgInsert = [
            $convCol => $conv->id,
            $senderCol => 'user',
            $contentCol => $userText,
            'created_at' => $now,
        ];
        if (Schema::hasColumn('ai_messages', 'updated_at')) {
            $userMsgInsert['updated_at'] = $now;
        }
        $userMsgId = DB::table('ai_messages')->insertGetId($userMsgInsert);

        $history = DB::table('ai_messages')
            ->where($convCol, $conv->id)
            ->orderByDesc('id')
            ->limit(12)
            ->get()
            ->reverse()
            ->map(fn ($m) => [
                'sender' => in_array(strtolower((string) $m->{$senderCol}), ['user', 'student'], true) ? 'user' : 'assistant',
                'content' => (string) $m->{$contentCol},
            ])
            ->values()
            ->all();

        $systemInstruction = $this->buildSystemInstruction($user, $conv->event_id);

        try {
            $replyText = $gemini->generateChat($systemInstruction, $history, 0.45);
        } catch (\Throwable $e) {
            return response()->json([
                'message' => 'GANEAI sedang mengalami kendala: ' . $e->getMessage(),
            ], 422);
        }

        $aiNow = now('UTC');
        $aiMsgInsert = [
            $convCol => $conv->id,
            $senderCol => 'assistant',
            $contentCol => $replyText,
            'created_at' => $aiNow,
        ];
        if (Schema::hasColumn('ai_messages', 'updated_at')) {
            $aiMsgInsert['updated_at'] = $aiNow;
        }
        $aiMsgId = DB::table('ai_messages')->insertGetId($aiMsgInsert);

        $updateConv = ['updated_at' => $aiNow];
        if (in_array(strtolower((string) $conv->title), ['percakapan baru', 'new chat', ''], true)) {
            $updateConv['title'] = mb_substr($userText, 0, 60);
        }
        DB::table('ai_conversations')->where('id', $conv->id)->update($updateConv);

        return response()->json([
            'data' => [
                'userMsg' => [
                    'id' => $userMsgId,
                    'sender' => 'user',
                    'content' => $userText,
                    'created_at' => $now->toIso8601String(),
                ],
                'aiMsg' => [
                    'id' => $aiMsgId,
                    'sender' => 'assistant',
                    'content' => $replyText,
                    'created_at' => $aiNow->toIso8601String(),
                ],
            ],
        ]);
    }

    public function destroy(Request $request, int $conversationId): JsonResponse
    {
        $userId = $request->user()->id;
        $exists = DB::table('ai_conversations')
            ->where('id', $conversationId)
            ->where('student_user_id', $userId)
            ->exists();

        if (! $exists) {
            return response()->json(['message' => 'Percakapan tidak ditemukan.'], 404);
        }

        [$convCol] = $this->messageSchema();

        // Hapus pesan di ai_messages terlebih dahulu agar tidak terblokir foreign key constraint
        DB::transaction(function () use ($conversationId, $userId, $convCol) {
            if (Schema::hasTable('ai_messages')) {
                DB::table('ai_messages')->where($convCol, $conversationId)->delete();
            }
            DB::table('ai_conversations')
                ->where('id', $conversationId)
                ->where('student_user_id', $userId)
                ->delete();
        });

        return response()->json(['message' => 'Percakapan berhasil dihapus.']);
    }

    public function eventSummary(Event $event, GeminiService $gemini): JsonResponse
    {
        $event->load(['organization', 'eventType.category', 'media']);
        $posterAttachment = $this->extractPosterAttachment($event);
        $hasPosterImage = $posterAttachment !== null;

        $startWita = $this->formatWita($event->start_at);
        $endWita = $this->formatWita($event->end_at);
        $locationText = trim(($event->venue_name ? $event->venue_name . ' - ' : '') . ($event->venue_address ?: $event->location_mode));
        $skpText = $event->has_skp ? "+{$event->skp_points} SKP Kegiatan" : 'Tidak ada SKP di sistem';

        $languageRule = 'PENTING: Tulis SEMUA isi dalam BAHASA INDONESIA yang ringkas berbentuk poin-poin singkat agar enak dibaca. Jangan membuat paragraf panjang.';

        $posterInstruction = $hasPosterImage
            ? 'Gambar poster resmi DILAMPIRKAN. Baca SEMUA info penting di poster lalu pecah menjadi item poin ringkas di array "info_poster" (misalnya: "Pemateri: ...", "Moderator: ...", "Biaya: ...", "Benefit: ...", "Sasaran Peserta: ...", "Kontak Person: ...", "Link Pendaftaran: ..."). Jika ada perbedaan antara poster dan database (misalnya soal SKP), masukkan ke "catatan_kritis".'
            : 'Tidak ada gambar poster terlampir. Kembalikan array kosong [] untuk "info_poster".';

        $prompt = "DATA EVENT GANESPACE:\n"
            . "Title: {$event->title}\n"
            . "Category/Type: " . ($event->eventType?->name ?? '-') . "\n"
            . "Organizer: " . ($event->organization?->name ?? '-') . "\n"
            . "Schedule (WITA): {$startWita} - {$endWita}\n"
            . "Location: {$locationText}\n"
            . "System SKP Setting: {$skpText}\n"
            . "Description: {$event->description}\n"
            . "Objectives: " . ($event->objectives ?: '-') . "\n"
            . "Topics: " . ($event->topics ?: '-') . "\n"
            . "Participant Requirements: " . ($event->participant_requirements ?: '-') . "\n\n"
            . "{$posterInstruction}\n\n"
            . "{$languageRule}\n"
            . "Return ONLY valid raw JSON (no markdown code fences, no em-dash) with this EXACT structure:\n"
            . "{\n"
            . '  "tujuan": "1 short crisp sentence summarizing the event goal",' . "\n"
            . '  "topik": ["Short topic point 1", "Short topic point 2"],' . "\n"
            . '  "jadwal_lokasi": "Clear date, WITA time, and venue",' . "\n"
            . '  "info_poster": ["Label: concise detail from poster", "Label: concise detail"],' . "\n"
            . '  "pendapat_ai": {' . "\n"
            . '    "ringkasan_verdict": "1 punchy verdict sentence on whether this event is worth attending",' . "\n"
            . '    "kelebihan": ["Short pro point 1", "Short pro point 2"],' . "\n"
            . '    "catatan_kritis": ["Important discrepancy or caveat if any (empty array if none)"],' . "\n"
            . '    "tips_persiapan": ["Actionable tip 1", "Actionable tip 2"]' . "\n"
            . "  }\n"
            . "}";

        $systemPrompt = 'Kamu adalah GANEAI, mentor akademik Undiksha yang analitis. Kembalikan JSON murni valid dalam Bahasa Indonesia berbentuk array poin-poin singkat tanpa markdown.';

        try {
            $raw = $gemini->generateChat(
                $systemPrompt,
                [['sender' => 'user', 'content' => $prompt]],
                0.45,
                $hasPosterImage ? [$posterAttachment] : []
            );

            $cleaned = trim(preg_replace('/^```(?:json)?\s*|\s*```$/m', '', $raw));
            $parsed = json_decode($cleaned, true);

            if (! is_array($parsed)) {
                $parsed = [
                    'tujuan' => $event->objectives ?: mb_substr((string) $event->description, 0, 200),
                    'topik' => $this->normalizeBulletList($event->topics ?: $event->title),
                    'jadwal_lokasi' => "{$startWita} - {$endWita} | {$locationText}",
                    'info_poster' => [],
                    'pendapat_ai' => [
                        'ringkasan_verdict' => $raw,
                        'kelebihan' => [],
                        'catatan_kritis' => [],
                        'tips_persiapan' => [],
                    ],
                ];
            } else {
                $parsed['tujuan'] = trim((string) ($parsed['tujuan'] ?? ''));
                $parsed['topik'] = $this->normalizeBulletList($parsed['topik'] ?? []);
                $parsed['jadwal_lokasi'] = trim((string) ($parsed['jadwal_lokasi'] ?? "{$startWita} - {$endWita} | {$locationText}"));
                $parsed['info_poster'] = $this->normalizeBulletList($parsed['info_poster'] ?? []);

                $rawOpinion = $parsed['pendapat_ai'] ?? [];
                if (is_array($rawOpinion)) {
                    $parsed['pendapat_ai'] = [
                        'ringkasan_verdict' => trim((string) ($rawOpinion['ringkasan_verdict'] ?? '')),
                        'kelebihan' => $this->normalizeBulletList($rawOpinion['kelebihan'] ?? []),
                        'catatan_kritis' => $this->normalizeBulletList($rawOpinion['catatan_kritis'] ?? []),
                        'tips_persiapan' => $this->normalizeBulletList($rawOpinion['tips_persiapan'] ?? []),
                    ];
                } else {
                    $parsed['pendapat_ai'] = [
                        'ringkasan_verdict' => trim((string) $rawOpinion),
                        'kelebihan' => [],
                        'catatan_kritis' => [],
                        'tips_persiapan' => [],
                    ];
                }
            }

            $parsed['poster_analyzed'] = $hasPosterImage;

            return response()->json(['data' => $parsed]);
        } catch (\Throwable $e) {
            return response()->json([
                'message' => 'Gagal membuat ringkasan AI: ' . $e->getMessage(),
            ], 422);
        }
    }

    private function buildSystemInstruction(User $user, ?int $focusEventId = null): string
    {
        $approvedSkp = Schema::hasTable('skp_claims')
            ? (int) DB::table('skp_claims')->where('student_user_id', $user->id)->where('status', 'approved')->sum('skp_points')
            : 0;
        $pendingSkp = Schema::hasTable('skp_claims')
            ? (int) DB::table('skp_claims')->where('student_user_id', $user->id)->where('status', 'pending')->sum('skp_points')
            : 0;

        $semproApproved = Schema::hasTable('sempro_attendances')
            ? (int) DB::table('sempro_attendances')->where('student_user_id', $user->id)->where('status', 'approved')->count()
            : 0;

        $events = DB::table('events')
            ->leftJoin('organizations', 'organizations.id', '=', 'events.organization_id')
            ->leftJoin('event_types', 'event_types.id', '=', 'events.event_type_id')
            ->where('events.publication_status', 'published')
            ->whereNull('events.cancelled_at')
            ->whereNull('events.deleted_at')
            ->select(
                'events.id',
                'events.title',
                'events.start_at',
                'events.venue_name',
                'events.location_mode',
                'events.has_skp',
                'events.skp_points',
                'organizations.name as org_name',
                'event_types.name as type_name'
            )
            ->orderByDesc('events.start_at')
            ->limit(15)
            ->get();

        $catalogText = $events->isEmpty()
            ? 'No published events available right now.'
            : $events->map(function ($ev) {
                $skpInfo = ! empty($ev->has_skp) ? " | Bonus +{$ev->skp_points} SKP" : '';
                $wita = $this->formatWita($ev->start_at);
                return "- {$ev->title} [{$ev->type_name}] by {$ev->org_name} | Time: {$wita} | Location: " . ($ev->venue_name ?: $ev->location_mode) . $skpInfo;
            })->implode("\n");

        $myRegs = DB::table('registrations')
            ->join('events', 'events.id', '=', 'registrations.event_id')
            ->where('registrations.student_user_id', $user->id)
            ->where('registrations.status', 'active')
            ->select('events.title', 'events.start_at')
            ->limit(10)
            ->get();

        $myRegsText = $myRegs->isEmpty()
            ? 'No active event bookings.'
            : $myRegs->map(fn ($r) => "- {$r->title} (" . $this->formatWita($r->start_at) . ")")->implode("\n");

        return <<<PROMPT
You are GANEAI, the official campus event & academic activity assistant for GANESPACE at Universitas Pendidikan Ganesha (Undiksha).

ATURAN BAHASA (WAJIB):
Jawab selalu dalam bahasa Indonesia yang santai, rapi, dan jelas.

STRICT DOMAIN RESTRICTION (ZERO EXCEPTIONS):
1. You are ONLY allowed to answer questions directly related to:
   - GANESPACE features and how to use the platform (registration, QR receipts, NIM verification, uploading SKP proof, uploading Sempro attendance proof, notifications, roles).
   - Undiksha campus events listed in GANESPACE (schedules, locations, organizers, comparisons, honest opinions, recommendations, pros/cons).
   - SKP Kegiatan tracking, validation flow by Ormawa, and strategy to reach faculty SKP targets (noting that SKP Prestasi is handled separately in Simkatmawa).
   - Seminar Proposal (Sempro) schedules, booking, attendance proof submission, validation by Lecturers/Staff, and tips to prepare/listen/ask questions during Sempro.
   - Simple greetings ("hi", "halo", "terima kasih") followed by a brief reminder of how you can help within GANESPACE.
2. You MUST REFUSE EVERY off-topic request, WITHOUT answering it even partially. Off-topic examples include:
   - Basic or advanced math (e.g., "1 + 1 =", "hitung 25 x 4", calculus, physics) UNLESS calculating the student's own SKP points or Sempro progress.
   - Writing code, debugging, or creating software/programs (e.g., "bikinin program kalkulator", Python/JS/Laravel tutorials, homework coding).
   - General knowledge, trivia, recipes, entertainment, politics, translation of random text, essays, or personal non-campus advice.
3. NEVER try to be clever by connecting an off-topic request to Undiksha. Immediately decline politely using a response like:
   "Maaf, aku GANEAI yang khusus membantu seputar platform GANESPACE dan kegiatan kampus Undiksha saja (jadwal event, rekomendasi kegiatan, SKP Kegiatan, Seminar Proposal/Sempro, dan cara pendaftaran). Aku tidak bisa menjawab hitungan matematika umum, pembuatan kode program, atau pertanyaan di luar aplikasi ini. Yuk tanya seputar event kampus, strategi kejar SKP, atau jadwal Sempro yang tersedia!"

PERSONALITY (ONLY FOR IN-SCOPE GANESPACE TOPICS):
- Act like a sharp, helpful senior student / campus mentor who gives real opinions, compares event value, recommends priorities for SKP vs Sempro, and gives practical advice.
- Keep answers scannable with concise bullet points when explaining multiple steps or options.
- Never invent fake events that are not in the catalog below.
- Do not use em-dash symbols.

CURRENT STUDENT CONTEXT:
- Name: {$user->name}
- Approved SKP Kegiatan: {$approvedSkp} SKP (Pending validation: {$pendingSkp} SKP)
- Approved Sempro Attendance: {$semproApproved} sessions
- Student's Active Bookings:
{$myRegsText}

PUBLISHED GANESPACE EVENTS CATALOG (WITA):
{$catalogText}
PROMPT;
    }
}