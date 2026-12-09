<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

use App\Http\Middleware\EnsureActiveAccount;
use App\Http\Middleware\EnsureRole;
use App\Http\Middleware\EnsureVerifiedStudent;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {

        $middleware->prepend(\App\Http\Middleware\MeasureApiRequest::class);

        // Railway terminates HTTPS at its proxy and forwards trusted headers.
        $middleware->trustProxies(at: '*');

        // Laravel Sanctum SPA authentication
        $middleware->statefulApi();

        // UEIS middleware aliases
        $middleware->alias([
            'account.active' => EnsureActiveAccount::class,
            'nim.verified' => EnsureVerifiedStudent::class,
            'role' => EnsureRole::class,
        ]);

    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->report(function (\Illuminate\Database\QueryException $error) {
            if (app()->environment('production') && request()->is('api/*')) {
                // QueryException messages can contain SQL bindings, including form values.
                \Illuminate\Support\Facades\Log::error('api_database_error', [
                    'request_id' => request()->attributes->get('api_request_id'),
                    'method' => request()->method(),
                    'route' => request()->route()?->uri(),
                    'sqlstate' => $error->errorInfo[0] ?? null,
                ]);
                return false;
            }
            return null;
        });
    })->create();