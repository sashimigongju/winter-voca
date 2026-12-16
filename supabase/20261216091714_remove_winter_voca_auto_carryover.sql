-- Retire automatic rollover while preserving schedule labels and audit history.
DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid) FROM cron.job
      WHERE jobname = 'onlyone-vocab-carryover-kst';
  END IF;
END $$;

DROP FUNCTION IF EXISTS private.apply_voca_next_day_carryover(date, date, boolean);
DROP FUNCTION IF EXISTS private.apply_voca_carryover(date, boolean);
