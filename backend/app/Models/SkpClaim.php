<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SkpClaim extends Model
{
    protected $fillable = [
        'registration_id',
        'event_id',
        'student_user_id',
        'skp_points',
        'status',
        'proof_paths',
        'student_notes',
        'submission_count',
        'reviewed_by',
        'reviewed_at',
        'rejection_reason',
    ];

    protected $casts = [
        'proof_paths' => 'array',
        'skp_points' => 'integer',
        'submission_count' => 'integer',
        'reviewed_at' => 'datetime',
    ];

    public function event(): BelongsTo
    {
        return $this->belongsTo(Event::class);
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(User::class, 'student_user_id');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }
}