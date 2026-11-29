-- ============================================================================
-- Merla Coffee — Migración: CRM (clientes minoristas, mayoristas y seguimiento)
-- Correr en: Supabase → SQL Editor → New query → Run
-- Es idempotente: se puede correr más de una vez sin pisar datos ni puntos.
-- ============================================================================

-- 1) Extender tabla `clientes` manteniendo 100% compatibilidad con Club Merla
--    (email pasa a ser opcional para poder cargar leads B2B solo con teléfono/IG)
alter table clientes alter column email drop not null;
alter table clientes add column if not exists nombre text;
alter table clientes add column if not exists empresa text;
alter table clientes add column if not exists telefono text;
alter table clientes add column if not exists instagram text;
alter table clientes add column if not exists ciudad text;
alter table clientes add column if not exists provincia text;
alter table clientes add column if not exists tipo text not null default 'minorista';
alter table clientes add column if not exists etapa text not null default 'cliente';
alter table clientes add column if not exists etiquetas text[] not null default '{}';
alter table clientes add column if not exists notas text;
alter table clientes add column if not exists proximo_contacto date;
alter table clientes add column if not exists actualizado timestamptz not null default now();

alter table clientes drop constraint if exists clientes_tipo_check;
alter table clientes add constraint clientes_tipo_check
  check (tipo in ('minorista', 'mayorista', 'cafeteria', 'evento'));

alter table clientes drop constraint if exists clientes_etapa_check;
alter table clientes add constraint clientes_etapa_check
  check (etapa in ('prospecto', 'contactado', 'muestra', 'presupuestado', 'cliente', 'inactivo'));

create index if not exists clientes_proximo_contacto_idx
  on clientes (proximo_contacto) where proximo_contacto is not null;
create index if not exists clientes_tipo_etapa_idx on clientes (tipo, etapa);

-- 2) Historial de interacciones (notas, WhatsApp, llamadas, mails, muestras)
create table if not exists cliente_interacciones (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  tipo text not null default 'nota' check (tipo in ('nota', 'whatsapp', 'llamada', 'mail', 'muestra')),
  texto text not null check (char_length(texto) between 1 and 1000),
  creado timestamptz not null default now()
);
create index if not exists cliente_interacciones_cliente_idx
  on cliente_interacciones (cliente_id, creado desc);
alter table cliente_interacciones enable row level security;

-- 3) Backfill desde pedidos existentes (sin pisar puntos ni datos ya editados)
insert into clientes (email, nombre, telefono, ciudad, provincia, tipo, etapa)
select distinct on (lower(trim(cliente_email)))
  lower(trim(cliente_email)) as email,
  nullif(trim(envio->>'nombre'), '') as nombre,
  nullif(trim(envio->>'telefono'), '') as telefono,
  nullif(trim(envio->>'ciudad'), '') as ciudad,
  nullif(trim(envio->>'provincia'), '') as provincia,
  case when origen = 'mayorista' then 'mayorista' else 'minorista' end as tipo,
  case when estado = 'aprobado' then 'cliente' else 'prospecto' end as etapa
from pedidos
where cliente_email is not null and trim(cliente_email) <> ''
order by lower(trim(cliente_email)), (estado = 'aprobado') desc, creado desc
on conflict (email) do nothing;

-- Completar datos de contacto en clientes que ya existían por Club Merla
with ultimo_pedido as (
  select distinct on (lower(trim(cliente_email)))
    lower(trim(cliente_email)) as email,
    nullif(trim(envio->>'nombre'), '') as nombre,
    nullif(trim(envio->>'telefono'), '') as telefono,
    nullif(trim(envio->>'ciudad'), '') as ciudad,
    nullif(trim(envio->>'provincia'), '') as provincia,
    origen
  from pedidos
  where cliente_email is not null and trim(cliente_email) <> ''
  order by lower(trim(cliente_email)), (estado = 'aprobado') desc, creado desc
)
update clientes c
set
  nombre = coalesce(c.nombre, u.nombre),
  telefono = coalesce(c.telefono, u.telefono),
  ciudad = coalesce(c.ciudad, u.ciudad),
  provincia = coalesce(c.provincia, u.provincia),
  tipo = case when c.tipo = 'minorista' and u.origen = 'mayorista' then 'mayorista' else c.tipo end
from ultimo_pedido u
where lower(trim(c.email)) = u.email;
