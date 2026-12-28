-- Visitor details are personal data: delete meetings (and their passes) 90 days after they end, nightly at 02:00 India time.
create extension if not exists pg_cron;
select cron.schedule('purge-visits', '30 20 * * *', 'select public.purge_visits(90)');
