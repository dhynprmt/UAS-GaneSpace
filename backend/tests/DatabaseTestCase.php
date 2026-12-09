<?php

namespace Tests;

use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use LogicException;

abstract class DatabaseTestCase extends TestCase
{
    use DatabaseTransactions;

    public function createApplication()
    {
        $app = parent::createApplication();
        $connection = DB::connection();
        if (! $app->environment('testing') || $connection->getDatabaseName() !== 'ueis_test') {
            throw new LogicException('GaneSpace tests require a disposable ueis_test database.');
        }
        $database = match ($connection->getDriverName()) {
            'mysql' => $connection->selectOne('SELECT DATABASE() AS db')->db,
            'pgsql' => $connection->selectOne('SELECT current_database() AS db')->db,
            default => null,
        };
        if ($database !== 'ueis_test') {
            throw new LogicException('Unexpected database for GaneSpace tests.');
        }
        return $app;
    }
}
