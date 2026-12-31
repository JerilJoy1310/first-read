-- The database user the app signs in as. Run once per environment, with a password of your own:
--   create role first_read_app login password '...';
-- It can add to the record and read it. It has no right to change or remove an entry.
grant usage on schema first_read to first_read_app;
grant select, insert, update on
  first_read.workspaces, first_read.guides, first_read.submissions, first_read.messages, first_read.blobs,
  first_read.documents, first_read.runs, first_read.steps, first_read.policy_records,
  first_read.evaluations, first_read.usage_days
to first_read_app;
grant select, insert on first_read.events, first_read.decisions, first_read.approvals to first_read_app;
revoke all on function first_read.purge_workspaces(text) from public;
grant execute on function first_read.purge_workspaces(text) to first_read_app;
