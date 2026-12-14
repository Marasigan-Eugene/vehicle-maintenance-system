-- VMMS database schema for Supabase. Run in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Employee',
  role text not null default 'employee' check (role in ('admin','employee','viewer')),
  created_at timestamptz not null default now()
);

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  vehicle_name text not null,
  plate_number text not null unique,
  brand text not null,
  model text not null,
  year integer not null check (year between 1950 and 2100),
  date_acquired date,
  acquisition_cost numeric(12,2) not null default 0 check (acquisition_cost >= 0),
  current_mileage integer not null default 0 check (current_mileage >= 0),
  status text not null default 'Operational' check (status in ('Operational','Under Maintenance','Non-operational')),
  last_pms_date date,
  next_pms_date date,
  pms_interval_months integer not null default 3 check (pms_interval_months in (0,3,6,12)),
  remarks text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.maintenance_records (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  service_date date not null,
  maintenance_type text not null,
  description text not null,
  work_performed text,
  parts_replaced text,
  service_provider text,
  cost numeric(12,2) not null default 0 check (cost >= 0),
  odometer_km integer check (odometer_km is null or odometer_km >= 0),
  next_due_date date,
  status text not null default 'Completed' check (status in ('Completed','Pending','In Progress')),
  remarks text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid references public.vehicles(id) on delete cascade,
  title text not null,
  body text not null,
  due_date date,
  notification_type text not null default 'maintenance',
  is_read boolean not null default false,
  email_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique(vehicle_id, due_date, notification_type)
);

create index if not exists vehicles_next_pms_idx on public.vehicles(next_pms_date);
create index if not exists maintenance_vehicle_date_idx on public.maintenance_records(vehicle_id, service_date desc);
create index if not exists notifications_created_idx on public.notifications(created_at desc);

create or replace function public.current_user_role()
returns text language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid() $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles(id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)), 'employee')
  on conflict (id) do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.vehicles enable row level security;
alter table public.maintenance_records enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Authenticated users can read profiles" on public.profiles;
create policy "Authenticated users can read profiles" on public.profiles for select to authenticated using (true);
drop policy if exists "Admins can update profiles" on public.profiles;
create policy "Admins can update profiles" on public.profiles for update to authenticated using (public.current_user_role()='admin') with check (public.current_user_role()='admin');

drop policy if exists "Authenticated users can read vehicles" on public.vehicles;
create policy "Authenticated users can read vehicles" on public.vehicles for select to authenticated using (true);
drop policy if exists "Employees and admins can add vehicles" on public.vehicles;
create policy "Employees and admins can add vehicles" on public.vehicles for insert to authenticated with check (public.current_user_role() in ('admin','employee'));
drop policy if exists "Employees and admins can update vehicles" on public.vehicles;
create policy "Employees and admins can update vehicles" on public.vehicles for update to authenticated using (public.current_user_role() in ('admin','employee')) with check (public.current_user_role() in ('admin','employee'));
drop policy if exists "Admins can delete vehicles" on public.vehicles;
create policy "Admins can delete vehicles" on public.vehicles for delete to authenticated using (public.current_user_role()='admin');

drop policy if exists "Authenticated users can read maintenance" on public.maintenance_records;
create policy "Authenticated users can read maintenance" on public.maintenance_records for select to authenticated using (true);
drop policy if exists "Employees and admins can add maintenance" on public.maintenance_records;
create policy "Employees and admins can add maintenance" on public.maintenance_records for insert to authenticated with check (public.current_user_role() in ('admin','employee'));
drop policy if exists "Employees and admins can update maintenance" on public.maintenance_records;
create policy "Employees and admins can update maintenance" on public.maintenance_records for update to authenticated using (public.current_user_role() in ('admin','employee')) with check (public.current_user_role() in ('admin','employee'));
drop policy if exists "Admins can delete maintenance" on public.maintenance_records;
create policy "Admins can delete maintenance" on public.maintenance_records for delete to authenticated using (public.current_user_role()='admin');

drop policy if exists "Authenticated users can read notifications" on public.notifications;
create policy "Authenticated users can read notifications" on public.notifications for select to authenticated using (true);
drop policy if exists "Authenticated users can mark notifications read" on public.notifications;
create policy "Authenticated users can mark notifications read" on public.notifications for update to authenticated using (true) with check (true);

-- Promote the first administrator manually after creating their account:
-- update public.profiles set role='admin' where id=(select id from auth.users where email='admin@yourcompany.com');
