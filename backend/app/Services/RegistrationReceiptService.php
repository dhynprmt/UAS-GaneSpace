<?php

namespace App\Services;

use App\Models\Registration;
use Carbon\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Process\Process;

class RegistrationReceiptService
{
    private const PAGE_WIDTH = 595.28;
    private const PAGE_HEIGHT = 841.89;

    public function verificationUrl(Registration $record): string
    {
        return rtrim((string) config('ueis.frontend_url', 'http://localhost:5173'), '/')
            . '/verify/receipts/' . $record->public_uuid;
    }

    public function render(Registration $record, string $format): string
    {
        $url = $this->verificationUrl($record);

        if ($format === 'pdf') {
            return $this->renderBilingualPdf($record, $url);
        }

        if ($format === 'qr') {
            $pythonQr = $this->renderQrViaPython($url);
            if ($pythonQr !== null) {
                return $pythonQr;
            }

            $png = $this->fetchQrPng($url);
            if ($png !== null) {
                return $png;
            }
        }

        abort(503, 'Bukti pendaftaran belum dapat dibuat.');
    }

    private function renderQrViaPython(string $url): ?string
    {
        $script = resource_path('receipts/render.py');
        if (! is_file($script)) {
            return null;
        }

        $candidates = array_values(array_unique(array_filter([
            config('ueis.receipt_python'),
            'python',
            'py',
            'python3',
        ])));

        $payload = json_encode(['url' => $url], JSON_THROW_ON_ERROR);

        foreach ($candidates as $binary) {
            try {
                $process = new Process([(string) $binary, $script, 'qr']);
                $process->setTimeout(8);
                $process->setInput($payload);
                if ($process->run() === 0) {
                    $output = $process->getOutput();
                    if (str_starts_with($output, "\x89PNG")) {
                        return $output;
                    }
                }
            } catch (\Throwable $e) {
                Log::debug('Receipt Python QR failed', [
                    'binary' => $binary,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        return null;
    }

    private function fetchQrPng(string $url): ?string
    {
        $encoded = rawurlencode($url);
        $endpoints = [
            "https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=10&format=png&data={$encoded}",
            "https://quickchart.io/qr?size=320&margin=2&format=png&text={$encoded}",
        ];

        foreach ($endpoints as $endpoint) {
            try {
                $client = Http::timeout(10);
                if (app()->environment('local')) {
                    $client = $client->withoutVerifying();
                }

                $response = $client->get($endpoint);
                if ($response->successful()) {
                    $body = $response->body();
                    if (str_starts_with($body, "\x89PNG")) {
                        return $body;
                    }
                }
            } catch (\Throwable $e) {
                Log::warning('QR fallback endpoint failed', [
                    'endpoint' => $endpoint,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        return null;
    }

    private function fetchQrBaselineJpeg(string $url): ?array
    {
        if (function_exists('imagecreatefromstring') && function_exists('imagejpeg')) {
            $png = $this->fetchQrPng($url);
            if ($png !== null) {
                $img = @imagecreatefromstring($png);
                if ($img !== false) {
                    $w = imagesx($img);
                    $h = imagesy($img);
                    $rgb = imagecreatetruecolor($w, $h);
                    $white = imagecolorallocate($rgb, 255, 255, 255);
                    imagefill($rgb, 0, 0, $white);
                    imagecopy($rgb, $img, 0, 0, 0, 0, $w, $h);

                    ob_start();
                    imagejpeg($rgb, null, 95);
                    $jpegBytes = (string) ob_get_clean();

                    imagedestroy($rgb);
                    imagedestroy($img);

                    if ($jpegBytes !== '') {
                        return [
                            'bytes' => $jpegBytes,
                            'width' => $w,
                            'height' => $h,
                            'colorSpace' => '/DeviceRGB',
                        ];
                    }
                }
            }
        }

        try {
            $encoded = rawurlencode($url);
            $endpoint = "https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=10&format=jpg&data={$encoded}";
            $client = Http::timeout(10);
            if (app()->environment('local')) {
                $client = $client->withoutVerifying();
            }

            $response = $client->get($endpoint);
            if ($response->successful()) {
                $bytes = $response->body();
                $meta = $this->parseBaselineJpeg($bytes);
                if ($meta !== null) {
                    return [
                        'bytes' => $bytes,
                        'width' => $meta['width'],
                        'height' => $meta['height'],
                        'colorSpace' => $meta['colorSpace'],
                    ];
                }
            }
        } catch (\Throwable $e) {
            Log::warning('QR JPEG fallback failed', ['error' => $e->getMessage()]);
        }

        return null;
    }

    private function parseBaselineJpeg(string $bytes): ?array
    {
        $len = strlen($bytes);
        if ($len < 4 || ord($bytes[0]) !== 0xFF || ord($bytes[1]) !== 0xD8) {
            return null;
        }

        $offset = 2;
        while ($offset + 4 < $len) {
            while ($offset < $len && ord($bytes[$offset]) !== 0xFF) {
                $offset++;
            }
            while ($offset < $len && ord($bytes[$offset]) === 0xFF) {
                $offset++;
            }
            if ($offset >= $len) {
                break;
            }

            $marker = ord($bytes[$offset]);
            $offset++;

            if ($marker === 0xD9 || $marker === 0xDA) {
                break;
            }
            if ($offset + 2 > $len) {
                break;
            }

            $segLen = unpack('n', substr($bytes, $offset, 2))[1];
            if ($segLen < 2 || $offset + $segLen > $len) {
                break;
            }

            if ($marker === 0xC0 && $segLen >= 8) {
                $precision = ord($bytes[$offset + 2]);
                $height = unpack('n', substr($bytes, $offset + 3, 2))[1];
                $width = unpack('n', substr($bytes, $offset + 5, 2))[1];
                $components = ord($bytes[$offset + 7]);

                if ($precision === 8 && $width > 0 && $height > 0 && in_array($components, [1, 3], true)) {
                    return [
                        'width' => $width,
                        'height' => $height,
                        'colorSpace' => $components === 1 ? '/DeviceGray' : '/DeviceRGB',
                    ];
                }
            }

            $offset += $segLen;
        }

        return null;
    }

    private function renderBilingualPdf(Registration $record, string $url): string
    {
        $qrJpeg = $this->fetchQrBaselineJpeg($url);
        $hasQr = $qrJpeg !== null;

        $page1Stream = $this->buildReceiptPageStream($record, $url, 'id', $hasQr);
        $page2Stream = $this->buildReceiptPageStream($record, $url, 'en', $hasQr);

        $xObjectRes = $hasQr ? ' /XObject << /Im1 9 0 R >>' : '';

        $objects = [
            1 => '<< /Type /Catalog /Pages 2 0 R >>',
            2 => '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
            3 => sprintf(
                '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.2F %.2F] /Resources << /Font << /F1 5 0 R /F2 6 0 R >>%s >> /Contents 7 0 R >>',
                self::PAGE_WIDTH,
                self::PAGE_HEIGHT,
                $xObjectRes
            ),
            4 => sprintf(
                '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.2F %.2F] /Resources << /Font << /F1 5 0 R /F2 6 0 R >>%s >> /Contents 8 0 R >>',
                self::PAGE_WIDTH,
                self::PAGE_HEIGHT,
                $xObjectRes
            ),
            5 => '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
            6 => '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
            7 => "<< /Length " . strlen($page1Stream) . " >>\nstream\n{$page1Stream}endstream",
            8 => "<< /Length " . strlen($page2Stream) . " >>\nstream\n{$page2Stream}endstream",
        ];

        if ($hasQr) {
            $objects[9] = "<< /Type /XObject /Subtype /Image /Width {$qrJpeg['width']} /Height {$qrJpeg['height']} /ColorSpace {$qrJpeg['colorSpace']} /BitsPerComponent 8 /Filter /DCTDecode /Length "
                . strlen($qrJpeg['bytes']) . " >>\nstream\n{$qrJpeg['bytes']}\nendstream";
        }

        $pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
        $offsets = [];

        foreach ($objects as $num => $body) {
            $offsets[$num] = strlen($pdf);
            $pdf .= "{$num} 0 obj\n{$body}\nendobj\n";
        }

        $xrefOffset = strlen($pdf);
        $count = count($objects) + 1;
        $pdf .= "xref\n0 {$count}\n";
        $pdf .= "0000000000 65535 f \n";
        foreach ($objects as $num => $_) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$num]);
        }

        $pdf .= "trailer\n<< /Size {$count} /Root 1 0 R >>\nstartxref\n{$xrefOffset}\n%%EOF\n";

        return $pdf;
    }

    private function buildReceiptPageStream(Registration $record, string $url, string $lang, bool $hasQr): string
    {
        $isEn = $lang === 'en';
        $isActive = $record->status === 'active';

        $event = is_array($record->event_snapshot) ? $record->event_snapshot : [];
        $student = is_array($record->participant_snapshot) ? $record->participant_snapshot : [];

        $eventTitle = $this->cleanText((string) ($event['title'] ?? '-'));
        $organizer = $this->cleanText((string) ($event['organizer'] ?? '-'));
        $studentName = $this->cleanText((string) ($student['name'] ?? '-'));
        $studentNim = $this->cleanText((string) ($student['nim'] ?? '-'));
        $location = $this->cleanText((string) ($event['location'] ?? '-'));
        $regCode = $this->cleanText((string) $record->registration_code);

        $startFormatted = $this->schedule($event['start_at'] ?? null, $lang) ?? '-';
        $endFormatted = $this->schedule($event['end_at'] ?? null, $lang) ?? '-';
        $issuedFormatted = $this->schedule($record->registered_at ?? now('UTC'), $lang) ?? '-';

        $labels = $isEn ? [
            'eyebrow' => 'GANESPACE  |  GANESHA UNIVERSITY OF EDUCATION',
            'title' => 'EVENT REGISTRATION RECEIPT',
            'subtitle' => 'Official Participant Identity Document',
            'badge_status' => $isActive ? 'REGISTERED' : 'CANCELLED',
            'badge_lang' => 'English  |  Page 2 of 2',
            'event_title' => 'EVENT TITLE',
            'organizer' => 'ORGANIZER',
            'reg_code' => 'REGISTRATION CODE',
            'student_name' => 'PARTICIPANT NAME',
            'nim' => 'STUDENT ID (NIM)',
            'status_label' => 'STATUS',
            'status_value' => $isActive ? 'Active Registration' : 'Cancelled',
            'issued_at' => 'ISSUED AT',
            'qr_header' => 'QR VERIFICATION',
            'qr_hint' => 'Scan QR to verify receipt',
            'qr_fallback' => 'ONLINE VERIFICATION',
            'start_time' => 'START TIME',
            'end_time' => 'END TIME',
            'location' => 'VENUE & LOCATION',
            'verify_title' => 'OFFICIAL VERIFICATION LINK',
            'verify_hint' => 'Present this QR receipt to the event committee during on-site check-in.',
            'footer_1' => 'Automatically generated by GANESPACE Undiksha and valid without a signature.',
            'footer_2' => 'Page 2 of 2 (English Version)  |  See page 1 for the Indonesian version.',
        ] : [
            'eyebrow' => 'GANESPACE  |  UNIVERSITAS PENDIDIKAN GANESHA',
            'title' => 'BUKTI PENDAFTARAN KEGIATAN',
            'subtitle' => 'Dokumen Resmi Identitas Peserta',
            'badge_status' => $isActive ? 'TERDAFTAR' : 'DIBATALKAN',
            'badge_lang' => 'Indonesia  |  Hal. 1 dari 2',
            'event_title' => 'NAMA KEGIATAN',
            'organizer' => 'PENYELENGGARA',
            'reg_code' => 'KODE PENDAFTARAN',
            'student_name' => 'NAMA PESERTA',
            'nim' => 'NIM',
            'status_label' => 'STATUS',
            'status_value' => $isActive ? 'Terdaftar Aktif' : 'Dibatalkan',
            'issued_at' => 'WAKTU TERBIT',
            'qr_header' => 'VERIFIKASI QR',
            'qr_hint' => 'Pindai QR untuk verifikasi',
            'qr_fallback' => 'VERIFIKASI ONLINE',
            'start_time' => 'WAKTU MULAI',
            'end_time' => 'WAKTU SELESAI',
            'location' => 'LOKASI KEGIATAN',
            'verify_title' => 'TAUTAN VERIFIKASI RESMI',
            'verify_hint' => 'Tunjukkan bukti QR ini kepada panitia saat registrasi ulang di lokasi acara.',
            'footer_1' => 'Diterbitkan otomatis oleh GANESPACE Undiksha dan sah tanpa tanda tangan basah.',
            'footer_2' => 'Halaman 1 dari 2 (Bahasa Indonesia)  |  Lihat halaman 2 untuk versi Bahasa Inggris.',
        ];

        // Palet Bento GANESPACE (selaras dengan frontend)
        $pageBg = '0.969 0.976 0.992'; // #F7F9FD
        $white = '1 1 1';
        $navy = '0.063 0.169 0.412';   // #102B69
        $royal = '0.086 0.286 0.722';  // #1649B8
        $lime = '0.839 0.957 0.353';   // #D6F45A
        $ice = '0.918 0.945 1.000';    // #EAF1FF
        $soft = '0.961 0.969 0.988';   // #F5F7FC
        $coral = '1.000 0.353 0.373';  // #FF5A5F
        $ink = '0.090 0.125 0.200';    // #172033
        $slate = '0.392 0.455 0.545';  // #64748B
        $hairline = '0.886 0.910 0.941';

        $marginX = 38.0;
        $contentW = self::PAGE_WIDTH - ($marginX * 2); // 519.28
        $innerFullW = $contentW - 40.0;                // 479.28
        $leftW = 316.0;
        $colGap = 14.0;
        $rightW = $contentW - $leftW - $colGap;        // 189.28
        $leftInnerW = $leftW - 36.0;                   // 280.0

        // Hitung pembungkusan teks dinamis (tanpa pemotongan ellipsis)
        $titleSize = 13.5;
        $titleLeading = 18.0;
        $titleLines = $this->wrapTextByWidth($eventTitle, $innerFullW, $titleSize, true);
        if (count($titleLines) > 4) {
            $titleSize = 11.5;
            $titleLeading = 15.5;
            $titleLines = $this->wrapTextByWidth($eventTitle, $innerFullW, $titleSize, true);
        }

        $orgLines = $this->wrapTextByWidth($organizer, $innerFullW, 10.2, true);
        $codeLines = $this->wrapTextByWidth($regCode, $leftInnerW - 24.0, 12.2, true);
        $nameLines = $this->wrapTextByWidth($studentName, $leftInnerW, 11.0, true);
        $locLines = $this->wrapTextByWidth($location, $innerFullW, 10.0, false);
        $urlLines = $this->wrapTextByWidth($url, $innerFullW, 8.6, false);
        $hintLines = $this->wrapTextByWidth($labels['verify_hint'], $innerFullW, 8.2, false);

        // Hitung tinggi tiap kartu Bento secara dinamis
        $headerH = 84.0;
        $row1H = 64.0 + (count($titleLines) * $titleLeading) + (count($orgLines) * 14.5);

        $codeBoxH = 26.0 + (count($codeLines) * 15.0);
        $leftNeededH = 16.0 + $codeBoxH + 18.0 + 13.0 + (count($nameLines) * 15.0) + 14.0 + 28.0 + 14.0 + 27.0 + 16.0;
        $rightNeededH = 216.0;
        $row2H = max($leftNeededH, $rightNeededH);

        $row3H = 88.0 + (count($locLines) * 14.5);
        $row4H = 44.0 + (count($urlLines) * 12.5) + (count($hintLines) * 11.5);

        // Sesuaikan jarak antar-kartu otomatis bila konten sangat panjang agar tetap lega
        $gap = 15.0;
        $totalCardsH = $headerH + $row1H + $row2H + $row3H + $row4H + ($gap * 4);
        if ($totalCardsH > 744.0) {
            $gap = 10.0;
        }

        $commands = [];

        // 1. Latar belakang halaman
        $commands[] = sprintf('%s rg 0 0 %.2F %.2F re f', $pageBg, self::PAGE_WIDTH, self::PAGE_HEIGHT);

        $cursorTop = 806.0;

        // ============================================================
        // KARTU 0: HEADER BENTO NAVY
        // ============================================================
        $headerY = $cursorTop - $headerH;
        $commands[] = $this->bentoCard($marginX, $headerY, $contentW, $headerH, 14.0, $navy, $navy, 0.0);

        // Emblem monogram "G" minimalis di kiri header
        $commands[] = $white . ' rg ' . $this->roundedRectPath($marginX + 18, $headerY + 25, 34, 34, 17) . ' f';
        $commands[] = $this->drawCenteredText('F2', 17.0, $marginX + 35, $headerY + 36, 'G', $navy);

        // Teks Header
        $commands[] = $this->drawText('F2', 7.8, $marginX + 64, $headerY + 57, $labels['eyebrow'], $lime);
        $commands[] = $this->drawText('F2', 14.5, $marginX + 64, $headerY + 37, $labels['title'], $white);
        $commands[] = $this->drawText('F1', 8.6, $marginX + 64, $headerY + 21, $labels['subtitle'], '0.82 0.89 1.0');

        // Pill Status & Penanda Bahasa di kanan header
        $badgeW = 104.0;
        $badgeX = $marginX + $contentW - $badgeW - 18.0;
        $badgeCenterX = $badgeX + ($badgeW / 2);
        $statusFill = $isActive ? $lime : $coral;
        $statusTxt = $isActive ? $navy : $white;

        $commands[] = $statusFill . ' rg ' . $this->roundedRectPath($badgeX, $headerY + 42, $badgeW, 24, 12) . ' f';
        $commands[] = $this->drawCenteredText('F2', 9.2, $badgeCenterX, $headerY + 50.5, $labels['badge_status'], $statusTxt);
        $commands[] = $this->drawCenteredText('F1', 7.6, $badgeCenterX, $headerY + 24, $labels['badge_lang'], '0.84 0.90 1.0');

        $cursorTop = $headerY - $gap;

        // ============================================================
        // KARTU 1: NAMA KEGIATAN & PENYELENGGARA (FULL WIDTH - TANPA TERPOTONG)
        // ============================================================
        $row1Y = $cursorTop - $row1H;
        $commands[] = $this->bentoCard($marginX, $row1Y, $contentW, $row1H, 14.0, $white, $navy, 3.5);

        $y = $cursorTop - 22.0;
        $commands[] = $this->drawText('F2', 7.8, $marginX + 20, $y, $labels['event_title'], $royal);
        $y -= 17.5;

        foreach ($titleLines as $line) {
            $commands[] = $this->drawText('F2', $titleSize, $marginX + 20, $y, $line, $navy);
            $y -= $titleLeading;
        }

        // Garis tipis pemisah
        $divY = $y + ($titleLeading - 10.0);
        $commands[] = sprintf('%s RG 0.8 w %.2F %.2F m %.2F %.2F l S', $hairline, $marginX + 20, $divY, $marginX + $contentW - 20, $divY);

        $y = $divY - 14.0;
        $commands[] = $this->drawText('F2', 7.5, $marginX + 20, $y, $labels['organizer'], $slate);
        $y -= 14.5;

        foreach ($orgLines as $line) {
            $commands[] = $this->drawText('F2', 10.2, $marginX + 20, $y, $line, $ink);
            $y -= 14.5;
        }

        $cursorTop = $row1Y - $gap;

        // ============================================================
        // KARTU 2: 2 KOLOM BENTO (KIRI: PESERTA & KODE | KANAN: QR CODE)
        // ============================================================
        $row2Y = $cursorTop - $row2H;
        $leftX = $marginX;
        $rightX = $marginX + $leftW + $colGap;

        $commands[] = $this->bentoCard($leftX, $row2Y, $leftW, $row2H, 14.0, $white, $navy, 3.5);
        $commands[] = $this->bentoCard($rightX, $row2Y, $rightW, $row2H, 14.0, $soft, $navy, 3.5);

        // -- Konten Kartu Kiri
        $ly = $cursorTop - 16.0;

        // Kotak Kode Pendaftaran di dalam kartu kiri
        $codeBoxY = $ly - $codeBoxH;
        $commands[] = $ice . ' rg ' . $this->roundedRectPath($leftX + 16, $codeBoxY, $leftW - 32, $codeBoxH, 10.0) . ' f';
        $commands[] = '0.72 0.81 0.98 RG 0.9 w ' . $this->roundedRectPath($leftX + 16, $codeBoxY, $leftW - 32, $codeBoxH, 10.0) . ' S';
        $commands[] = $this->drawText('F2', 7.2, $leftX + 28, $ly - 13.0, $labels['reg_code'], $slate);

        $cy = $ly - 29.0;
        foreach ($codeLines as $cLine) {
            $commands[] = $this->drawText('F2', 12.2, $leftX + 28, $cy, $cLine, $royal);
            $cy -= 15.0;
        }

        // Nama Peserta
        $ly = $codeBoxY - 18.0;
        $commands[] = $this->drawText('F2', 7.4, $leftX + 18, $ly, $labels['student_name'], $slate);
        $ly -= 14.5;
        foreach ($nameLines as $nLine) {
            $commands[] = $this->drawText('F2', 11.0, $leftX + 18, $ly, $nLine, $navy);
            $ly -= 15.0;
        }

        // Garis tipis pemisah
        $div2Y = $ly + 6.0;
        $commands[] = sprintf('%s RG 0.8 w %.2F %.2F m %.2F %.2F l S', $hairline, $leftX + 18, $div2Y, $leftX + $leftW - 18, $div2Y);

        // NIM & Status (sejajar rapi)
        $ly = $div2Y - 14.0;
        $commands[] = $this->drawText('F2', 7.4, $leftX + 18, $ly, $labels['nim'], $slate);
        $commands[] = $this->drawText('F2', 10.5, $leftX + 18, $ly - 14.0, $studentNim, $ink);

        $commands[] = $this->drawText('F2', 7.4, $leftX + 158, $ly, $labels['status_label'], $slate);
        $commands[] = $this->drawText('F2', 10.0, $leftX + 158, $ly - 14.0, $labels['status_value'], $isActive ? '0.02 0.47 0.34' : '0.86 0.15 0.15');

        // Garis tipis pemisah
        $div3Y = $ly - 24.0;
        $commands[] = sprintf('%s RG 0.8 w %.2F %.2F m %.2F %.2F l S', $hairline, $leftX + 18, $div3Y, $leftX + $leftW - 18, $div3Y);

        // Waktu Terbit
        $ly = $div3Y - 14.0;
        $commands[] = $this->drawText('F2', 7.4, $leftX + 18, $ly, $labels['issued_at'], $slate);
        $commands[] = $this->drawText('F1', 9.5, $leftX + 18, $ly - 13.5, $issuedFormatted, $ink);

        // -- Konten Kartu Kanan (QR rata tengah vertikal & horizontal)
        $qrCenterX = $rightX + ($rightW / 2);
        $qrInnerBlockH = 186.0;
        $qrTopY = $row2Y + (($row2H + $qrInnerBlockH) / 2);

        $commands[] = $this->drawCenteredText('F2', 7.6, $qrCenterX, $qrTopY - 8.0, $labels['qr_header'], $navy);

        $frameSize = 136.0;
        $frameX = $qrCenterX - ($frameSize / 2);
        $frameY = $qrTopY - 18.0 - $frameSize;

        $commands[] = $white . ' rg ' . $this->roundedRectPath($frameX, $frameY, $frameSize, $frameSize, 10.0) . ' f';
        $commands[] = $navy . ' RG 1.0 w ' . $this->roundedRectPath($frameX, $frameY, $frameSize, $frameSize, 10.0) . ' S';

        if ($hasQr) {
            $imgSize = 122.0;
            $imgX = $qrCenterX - ($imgSize / 2);
            $imgY = $frameY + (($frameSize - $imgSize) / 2);
            $commands[] = sprintf('q %.2F 0 0 %.2F %.2F %.2F cm /Im1 Do Q', $imgSize, $imgSize, $imgX, $imgY);
        } else {
            $commands[] = $this->drawCenteredText('F2', 8.0, $qrCenterX, $frameY + 64, $labels['qr_fallback'], $navy);
        }

        $commands[] = $this->drawCenteredText('F2', 7.8, $qrCenterX, $frameY - 15.0, $regCode, $royal);
        $commands[] = $this->drawCenteredText('F1', 7.4, $qrCenterX, $frameY - 28.0, $labels['qr_hint'], $slate);

        $cursorTop = $row2Y - $gap;

        // ============================================================
        // KARTU 3: JADWAL & LOKASI KEGIATAN (FULL WIDTH)
        // ============================================================
        $row3Y = $cursorTop - $row3H;
        $commands[] = $this->bentoCard($marginX, $row3Y, $contentW, $row3H, 14.0, $white, $navy, 3.5);

        $midX = $marginX + ($contentW / 2);
        $commands[] = $this->drawText('F2', 7.5, $marginX + 20, $cursorTop - 21.0, $labels['start_time'], $royal);
        $commands[] = $this->drawText('F2', 10.5, $marginX + 20, $cursorTop - 37.0, $startFormatted, $navy);

        // Pembatas vertikal halus antara Mulai & Selesai
        $commands[] = sprintf('%s RG 0.8 w %.2F %.2F m %.2F %.2F l S', $hairline, $midX, $cursorTop - 15.0, $midX, $cursorTop - 43.0);

        $commands[] = $this->drawText('F2', 7.5, $midX + 18, $cursorTop - 21.0, $labels['end_time'], $royal);
        $commands[] = $this->drawText('F2', 10.5, $midX + 18, $cursorTop - 37.0, $endFormatted, $navy);

        // Garis tipis pemisah
        $div4Y = $cursorTop - 52.0;
        $commands[] = sprintf('%s RG 0.8 w %.2F %.2F m %.2F %.2F l S', $hairline, $marginX + 20, $div4Y, $marginX + $contentW - 20, $div4Y);

        $y = $div4Y - 15.0;
        $commands[] = $this->drawText('F2', 7.5, $marginX + 20, $y, $labels['location'], $royal);
        $y -= 15.0;
        foreach ($locLines as $lLine) {
            $commands[] = $this->drawText('F1', 10.0, $marginX + 20, $y, $lLine, $ink);
            $y -= 14.5;
        }

        $cursorTop = $row3Y - $gap;

        // ============================================================
        // KARTU 4: STRIP TAUTAN VERIFIKASI & CATATAN (SOFT ICE BLUE)
        // ============================================================
        $row4Y = $cursorTop - $row4H;
        $commands[] = $this->bentoCard($marginX, $row4Y, $contentW, $row4H, 12.0, $ice, $navy, 2.5);

        $y = $cursorTop - 19.0;
        $commands[] = $this->drawText('F2', 7.6, $marginX + 20, $y, $labels['verify_title'], $navy);
        $y -= 13.5;

        foreach ($urlLines as $uLine) {
            $commands[] = $this->drawText('F1', 8.6, $marginX + 20, $y, $uLine, $royal);
            $y -= 12.5;
        }

        $y -= 4.0;
        foreach ($hintLines as $hLine) {
            $commands[] = $this->drawText('F1', 8.2, $marginX + 20, $y, $hLine, $slate);
            $y -= 11.5;
        }

        // ============================================================
        // FOOTER MINIMALIS DI BAGIAN BAWAH HALAMAN
        // ============================================================
        $commands[] = $this->drawCenteredText('F2', 7.8, self::PAGE_WIDTH / 2, 34.0, $labels['footer_1'], $navy);
        $commands[] = $this->drawCenteredText('F1', 7.4, self::PAGE_WIDTH / 2, 22.0, $labels['footer_2'], $slate);

        return implode("\n", $commands) . "\n";
    }

    private function bentoCard(
        float $x,
        float $y,
        float $w,
        float $h,
        float $r,
        string $fillRgb,
        string $borderRgb,
        float $shadowDepth = 3.5
    ): string {
        $parts = [];

        if ($shadowDepth > 0) {
            $parts[] = $borderRgb . ' rg ' . $this->roundedRectPath($x, $y - $shadowDepth, $w, $h, $r) . ' f';
        }

        $parts[] = $fillRgb . ' rg ' . $this->roundedRectPath($x, $y, $w, $h, $r) . ' f';
        $parts[] = $borderRgb . ' RG 1.4 w ' . $this->roundedRectPath($x, $y, $w, $h, $r) . ' S';

        return implode("\n", $parts);
    }

    private function roundedRectPath(float $x, float $y, float $w, float $h, float $r): string
    {
        $r = min($r, $w / 2, $h / 2);
        $k = 0.55228475 * $r;

        return sprintf(
            '%.2F %.2F m %.2F %.2F l %.2F %.2F %.2F %.2F %.2F %.2F c %.2F %.2F l %.2F %.2F %.2F %.2F %.2F %.2F c %.2F %.2F l %.2F %.2F %.2F %.2F %.2F %.2F c %.2F %.2F l %.2F %.2F %.2F %.2F %.2F %.2F c h',
            $x + $r, $y,
            $x + $w - $r, $y,
            $x + $w - $r + $k, $y, $x + $w, $y + $r - $k, $x + $w, $y + $r,
            $x + $w, $y + $h - $r,
            $x + $w, $y + $h - $r + $k, $x + $w - $r + $k, $y + $h, $x + $w - $r, $y + $h,
            $x + $r, $y + $h,
            $x + $r - $k, $y + $h, $x, $y + $h - $r + $k, $x, $y + $h - $r,
            $x, $y + $r,
            $x, $y + $r - $k, $x + $r - $k, $y, $x + $r, $y
        );
    }

    private function drawText(string $font, float $size, float $x, float $y, string $text, string $rgb): string
    {
        $safe = $this->pdfText($text);
        return sprintf('BT /%s %.1F Tf %s rg %.2F %.2F Td (%s) Tj ET', $font, $size, $rgb, $x, $y, $safe);
    }

    private function drawCenteredText(string $font, float $size, float $centerX, float $y, string $text, string $rgb): string
    {
        $width = $this->estimateTextWidth($text, $size, $font === 'F2');
        $x = max(10.0, $centerX - ($width / 2));

        return $this->drawText($font, $size, $x, $y, $text, $rgb);
    }

    private function wrapTextByWidth(string $text, float $maxWidth, float $fontSize, bool $bold = false): array
    {
        $clean = trim($text);
        if ($clean === '') {
            return ['-'];
        }

        $safeMax = max(40.0, $maxWidth * 0.96);
        $rawWords = preg_split('/\s+/', $clean) ?: [$clean];

        // Pecah token sangat panjang (seperti URL panjang tanpa spasi) agar tidak keluar kotak
        $tokens = [];
        foreach ($rawWords as $word) {
            if ($this->estimateTextWidth($word, $fontSize, $bold) <= $safeMax) {
                $tokens[] = $word;
                continue;
            }

            $chunk = '';
            $chars = preg_split('//u', $word, -1, PREG_SPLIT_NO_EMPTY) ?: str_split($word);
            foreach ($chars as $ch) {
                $candidate = $chunk . $ch;
                if ($chunk !== '' && $this->estimateTextWidth($candidate, $fontSize, $bold) > $safeMax) {
                    $tokens[] = $chunk;
                    $chunk = $ch;
                } else {
                    $chunk = $candidate;
                }
            }
            if ($chunk !== '') {
                $tokens[] = $chunk;
            }
        }

        $lines = [];
        $current = '';
        foreach ($tokens as $token) {
            $candidate = $current === '' ? $token : ($current . ' ' . $token);
            if ($current !== '' && $this->estimateTextWidth($candidate, $fontSize, $bold) > $safeMax) {
                $lines[] = $current;
                $current = $token;
            } else {
                $current = $candidate;
            }
        }
        if ($current !== '') {
            $lines[] = $current;
        }

        return $lines ?: ['-'];
    }

    private function estimateTextWidth(string $text, float $size, bool $bold = false): float
    {
        $units = 0.0;
        $len = strlen($text);
        for ($i = 0; $i < $len; $i++) {
            $ch = $text[$i];
            if ($ch === ' ') {
                $units += 0.28;
            } elseif (str_contains('ilIjtfr.,:;|!()[]/', $ch)) {
                $units += 0.30;
            } elseif (str_contains('mwMW', $ch)) {
                $units += 0.85;
            } elseif (ctype_upper($ch)) {
                $units += 0.68;
            } elseif (ctype_digit($ch)) {
                $units += 0.56;
            } else {
                $units += 0.53;
            }
        }

        return $units * $size * ($bold ? 1.05 : 1.0);
    }

    private function cleanText(string $text): string
    {
        $normalized = str_replace(
            ['·', '•', '–', '—', "\r", "\n"],
            [' - ', ' - ', '-', '-', ' ', ' '],
            $text
        );
        $normalized = preg_replace('/\s{2,}/', ' ', $normalized) ?? $normalized;
        $trimmed = trim($normalized);

        return $trimmed !== '' ? $trimmed : '-';
    }

    private function pdfText(string $text): string
    {
        $converted = @iconv('UTF-8', 'Windows-1252//TRANSLIT//IGNORE', $text);
        if ($converted === false) {
            $converted = preg_replace('/[^\x20-\x7E]/', '', $text) ?? '';
        }

        return str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $converted);
    }

    private function schedule(mixed $date, string $lang = 'id'): ?string
    {
        if (empty($date)) {
            return null;
        }

        $dt = $date instanceof Carbon
            ? $date->copy()->timezone('Asia/Makassar')
            : Carbon::parse((string) $date)->timezone('Asia/Makassar');

        $monthsId = [1 => 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        $monthsEn = [1 => 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        $month = ($lang === 'en' ? $monthsEn : $monthsId)[(int) $dt->format('n')];

        return sprintf('%s %s %s, %s WITA', $dt->format('d'), $month, $dt->format('Y'), $dt->format('H:i'));
    }
}