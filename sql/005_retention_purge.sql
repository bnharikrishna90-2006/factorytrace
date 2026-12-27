-- FactoryTrace — Week 9 Privacy Retention Purge (90-day operator_ref erasure)
-- Preserves non-personal manufacturing quality telemetry while removing operator pseudonyms.

-- PostgreSQL variant:
WITH purged AS (
    UPDATE test_results
    SET operator_ref = NULL
    WHERE operator_ref IS NOT NULL
      AND tested_at < NOW() - INTERVAL '90 days'
    RETURNING event_id
)
INSERT INTO audit_log (actor, action, target, details, created_at)
SELECT
    'retention-job',
    'PURGE_OPERATOR_REFS',
    'test_results',
    'Nullified ' || COUNT(*) || ' expired operator_ref values older than 90 days',
    NOW()
FROM purged;
