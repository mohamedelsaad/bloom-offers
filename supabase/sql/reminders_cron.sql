-- Daily reminder schedule. Run this ONCE in the Supabase SQL editor AFTER you
-- deployed the send-reminders Edge Function (see README, step 6).
-- Replace the two placeholders first:
--   <PROJECT-REF>   your project ref (Settings > General), e.g. abcdxyzabcdxyz
--   <CRON-SECRET>   the same random value you set as the CRON_SECRET function secret

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://<PROJECT-REF>.supabase.co/functions/v1/send-reminders', 'reminders_function_url');
select vault.create_secret('<CRON-SECRET>', 'reminders_cron_secret');

-- 06:00 UTC = 08:00 Cairo in winter (09:00 during Egyptian summer time).
select cron.schedule(
  'bloom-daily-reminders',
  '0 6 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'reminders_function_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reminders_cron_secret')
    ),
    body := '{"source":"cron"}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

-- Useful checks:
--   select * from cron.job;
--   select * from cron.job_run_details order by start_time desc limit 10;
--   select * from net._http_response order by created desc limit 10;
-- To stop: select cron.unschedule('bloom-daily-reminders');
