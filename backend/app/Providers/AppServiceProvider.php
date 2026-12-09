<?php

namespace App\Providers;

use App\Http\Middleware\MeasureApiRequest;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        if ((int) config('ueis.slow_request_ms') > 0) {
            Event::listen(QueryExecuted::class, static function (QueryExecuted $query): void {
                if (app()->bound('request')) {
                    request()->attributes->get(MeasureApiRequest::class)?->record($query);
                }
            });
        }
        if (app()->environment('production')) {
            URL::forceScheme('https');
        }
    }
}
