-- Add the cancellation count to existing client tables.
alter table public.clients
  add column if not exists cancels integer not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.clients'::regclass
      and conname = 'clients_cancels_check'
  ) then
    alter table public.clients
      add constraint clients_cancels_check check (cancels >= 0);
  end if;
end
$$;

notify pgrst, 'reload schema';
