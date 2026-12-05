<?php

namespace App\Http\Controllers\Api\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\TurnstileVerifier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password as PasswordRule;
use Illuminate\Validation\ValidationException;

class PasswordController extends Controller
{
    public function forgot(Request $request, TurnstileVerifier $captcha): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'email', 'max:254'],
            'turnstile_token' => ['required', 'string', 'max:2048'],
        ]);
        $captcha->verify($data['turnstile_token'], $request);

        $email = Str::lower($data['email']);
        $user = User::query()->where('email', $email)->first();

        if ($user && $user->hasActiveRole('event_admin') && ! $user->isSuperAdmin()) {
            return response()->json([
                'message' => 'Perubahan password akun Event Admin hanya dapat dilakukan oleh UPA TIK (Super Admin).',
            ], 403);
        }

        Password::sendResetLink(['email' => $email]);

        return response()->json(['message' => 'If the account exists, a reset link will be sent.']);
    }

    public function reset(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'email', 'max:254'],
            'token' => ['required', 'string'],
            'password' => ['required', 'confirmed', PasswordRule::min(10)->letters()->numbers()],
        ]);

        $email = Str::lower($data['email']);
        $targetUser = User::query()->where('email', $email)->first();

        if ($targetUser && $targetUser->hasActiveRole('event_admin') && ! $targetUser->isSuperAdmin()) {
            return response()->json([
                'message' => 'Perubahan password akun Event Admin hanya dapat dilakukan oleh UPA TIK (Super Admin).',
            ], 403);
        }

        $status = Password::reset([
            'email' => $email,
            'token' => $data['token'],
            'password' => $data['password'],
        ], function (User $user, string $password) {
            DB::transaction(function () use ($user, $password) {
                $user->forceFill([
                    'password' => Hash::make($password),
                    'remember_token' => Str::random(60),
                ])->save();
                DB::table('sessions')->where('user_id', $user->id)->delete();
                $user->tokens()->delete();
            });
        });

        if ($status !== Password::PASSWORD_RESET) {
            throw ValidationException::withMessages(['token' => ['Reset link is invalid or expired.']]);
        }

        return response()->json(['message' => 'Password changed. Log in again.']);
    }
}