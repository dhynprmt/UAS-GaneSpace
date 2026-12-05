<?php

namespace App\Services;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

class TurnstileVerifier
{
    public function verify(string $token, Request $request): void
    {
        $secret = trim((string) config('ueis.turnstile.secret', ''));
        if ($secret === '') {
            throw new \RuntimeException('Cloudflare Turnstile is not configured.');
        }

        if (! app()->environment(['local', 'testing']) && preg_match('/^[123]x0{31}AA$/D', $secret)) {
            throw new \RuntimeException('Turnstile requires a production secret in this environment.');
        }

        $payload = [
            'secret' => $secret,
            'response' => trim($token),
        ];

        $ip = $request->ip();
        if (is_string($ip) && $ip !== '' && ! in_array($ip, ['127.0.0.1', '::1'], true)) {
            $payload['remoteip'] = $ip;
        }

        try {
            $client = Http::asForm()->timeout(10);

            if (app()->environment('local')) {
                $client = $client->withoutVerifying();
            }

            if ($proxy = config('ueis.turnstile.https_proxy')) {
                $client = $client->withOptions(['proxy' => ['https' => $proxy]]);
            }

            $response = $client->post(
                'https://challenges.cloudflare.com/turnstile/v0/siteverify',
                $payload
            );
        } catch (\Throwable $exception) {
            report($exception);
            throw ValidationException::withMessages([
                'turnstile_token' => [
                    app()->environment('local')
                        ? 'CAPTCHA gagal menghubungi Cloudflare: ' . $exception->getMessage()
                        : 'CAPTCHA could not be validated. Try again.',
                ],
            ]);
        }

        $body = $response->json();
        $expectedRaw = trim((string) config('ueis.turnstile.expected_hostname', ''));
        $expectedHostname = $expectedRaw !== ''
            ? (parse_url(str_contains($expectedRaw, '://') ? $expectedRaw : "http://{$expectedRaw}", PHP_URL_HOST) ?: $expectedRaw)
            : '';

        $returnedHostname = (string) ($body['hostname'] ?? '');
        $validHostname = $expectedHostname === ''
            || strcasecmp($returnedHostname, $expectedHostname) === 0;

        if (! $response->ok() || ($body['success'] ?? false) !== true || ! $validHostname) {
            $errorCodes = is_array($body['error-codes'] ?? null) ? $body['error-codes'] : [];

            Log::warning('Turnstile verification failed', [
                'http_status' => $response->status(),
                'success' => $body['success'] ?? null,
                'error_codes' => $errorCodes,
                'returned_hostname' => $returnedHostname,
                'expected_hostname' => $expectedHostname,
            ]);

            $detail = '';
            if (app()->environment('local')) {
                if (! $validHostname) {
                    $detail = " (Hostname mismatch: Cloudflare='{$returnedHostname}', Expected='{$expectedHostname}')";
                } elseif (! empty($errorCodes)) {
                    $detail = ' (' . implode(', ', $errorCodes) . ')';
                }
            }

            throw ValidationException::withMessages([
                'turnstile_token' => ['CAPTCHA verification failed or expired.' . $detail],
            ]);
        }
    }
}