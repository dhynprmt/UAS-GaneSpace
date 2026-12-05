<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class GeminiService
{
    /**
     * @param array<int, array{sender: string, content: string}> $historyMessages
     * @param array<int, array{mime_type: string, data: string}> $inlineAttachments
     */
    public function generateChat(
        string $systemInstruction,
        array $historyMessages,
        float $temperature = 0.55,
        array $inlineAttachments = []
    ): string {
        $rawKey = config('services.gemini.api_key', '');
        $apiKey = trim((string) $rawKey, " \t\n\r\0\x0B\"'");

        if ($apiKey === '' || str_contains($apiKey, 'TEMPEL_API_KEY')) {
            throw new RuntimeException('GEMINI_API_KEY belum dikonfigurasi pada environment backend.');
        }

        $primaryModel = trim((string) config('services.gemini.model', 'gemini-2.5-flash'));
        $modelsToTry = array_values(array_unique([
            $primaryModel,
            'gemini-2.5-flash',
            'gemini-2.0-flash',
            'gemini-2.0-flash-lite',
        ]));

        $contents = [];
        foreach ($historyMessages as $msg) {
            $role = ($msg['sender'] ?? 'user') === 'user' ? 'user' : 'model';
            $text = trim((string) ($msg['content'] ?? ''));
            if ($text === '') {
                continue;
            }
            $contents[] = [
                'role' => $role,
                'parts' => [['text' => $text]],
            ];
        }

        if (empty($contents)) {
            throw new RuntimeException('Pesan tidak boleh kosong.');
        }

        // Sisipkan lampiran gambar (poster) pada pesan terakhir (user)
        if (! empty($inlineAttachments)) {
            $lastIndex = array_key_last($contents);
            foreach ($inlineAttachments as $attachment) {
                if (! empty($attachment['mime_type']) && ! empty($attachment['data'])) {
                    $contents[$lastIndex]['parts'][] = [
                        'inlineData' => [
                            'mimeType' => $attachment['mime_type'],
                            'data' => $attachment['data'],
                        ],
                    ];
                }
            }
        }

        $payload = [
            'systemInstruction' => [
                'parts' => [['text' => $systemInstruction]],
            ],
            'contents' => $contents,
            'generationConfig' => [
                'temperature' => $temperature,
                'maxOutputTokens' => 1400,
            ],
        ];

        $lastError = 'Gagal menghubungi layanan Gemini AI.';

        foreach ($modelsToTry as $model) {
            $url = "https://generativelanguage.googleapis.com/v1beta/models/{$model}:generateContent?key={$apiKey}";

            try {
                $client = Http::timeout(40)->acceptJson();

                // Hindari cURL error 60 (SSL cert) pada PHP lokal Windows (XAMPP/Laragon)
                if (app()->environment('local')) {
                    $client = $client->withoutVerifying();
                }

                $response = $client->post($url, $payload);
            } catch (\Throwable $e) {
                $lastError = 'Koneksi ke server Gemini gagal: ' . $e->getMessage();
                Log::error('GeminiService connection error', [
                    'model' => $model,
                    'error' => $e->getMessage(),
                ]);
                continue;
            }

            if ($response->successful()) {
                $data = $response->json();
                $parts = $data['candidates'][0]['content']['parts'] ?? [];
                $reply = collect($parts)->pluck('text')->filter()->implode("\n");
                if (trim($reply) !== '') {
                    return trim($reply);
                }
            }

            $status = $response->status();
            $apiMsg = $response->json('error.message') ?? $response->body();
            $lastError = "Gemini ({$model}) error {$status}: " . mb_substr((string) $apiMsg, 0, 220);

            Log::warning('GeminiService API error', [
                'model' => $model,
                'status' => $status,
                'message' => $apiMsg,
            ]);

            if (in_array($status, [400, 401, 403], true)) {
                break;
            }
        }

        throw new RuntimeException($lastError);
    }
}