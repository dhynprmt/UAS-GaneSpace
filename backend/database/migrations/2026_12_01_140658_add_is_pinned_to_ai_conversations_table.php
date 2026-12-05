<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('ai_conversations') && ! Schema::hasColumn('ai_conversations', 'is_pinned')) {
            Schema::table('ai_conversations', function (Blueprint $table) {
                $table->boolean('is_pinned')->default(false)->after('title');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('ai_conversations') && Schema::hasColumn('ai_conversations', 'is_pinned')) {
            Schema::table('ai_conversations', function (Blueprint $table) {
                $table->dropColumn('is_pinned');
            });
        }
    }
};