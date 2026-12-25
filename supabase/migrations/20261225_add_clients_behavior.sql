-- Apply this to existing projects whose clients table predates the behavior field.
alter table public.clients
  add column if not exists behavior text not null default 'ask_cancel';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.clients'::regclass
      and conname = 'clients_behavior_check'
  ) then
    alter table public.clients
      add constraint clients_behavior_check
      check (behavior in (
        'cancel_after_dispatch',
        'gender_request',
        'time_waster',
        'ask_cancel',
        'normal'
      ));
  end if;
end
$$;

notify pgrst, 'reload schema';
