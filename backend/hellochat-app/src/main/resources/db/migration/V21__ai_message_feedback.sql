ALTER TABLE hc_ai_message
    ADD COLUMN feedback VARCHAR(16) NULL AFTER model_available,
    ADD COLUMN feedback_at DATETIME NULL AFTER feedback;

CREATE INDEX idx_ai_message_feedback ON hc_ai_message (feedback, feedback_at);
