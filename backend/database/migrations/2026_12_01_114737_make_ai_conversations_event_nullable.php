<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('ai_conversations') && Schema::hasColumn('ai_conversations', 'event_id')) {
            Schema::table('ai_conversations', function (Blueprint $table) {
                $table->unsignedBigInteger('event_id')->nullable()->change();
            });
        }

        if (! Schema::hasTable('ai_messages')) {
            Schema::create('ai_messages', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('conversation_id');
                $table->string('sender_role', 20); // user, assistant
                $table->longText('content');
                $table->dateTime('created_at', 6)->nullable();
                $table->dateTime('updated_at', 6)->nullable();

                $table->foreign('conversation_id')->references('id')->on('ai_conversations')->cascadeOnDelete();
                $table->index(['conversation_id', 'created_at'], 'ix_ai_messages_conv_created');
            });
        }
    }

    public function down(): void
    {
        // Tidak memaksa NOT NULL kembali agar data chat umum tidak hilang
    }
};