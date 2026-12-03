-- ============================================================
-- Merla Coffee — Migración: gastos (compras de materia prima, insumos, etc.)
-- Pegar TODO en: Supabase → SQL Editor → New query → Run
-- Es idempotente: se puede correr más de una vez sin romper nada.
--
-- POR QUÉ: el panel (/admin → Gastos) anota lo que se paga (café verde o
-- tostado, sobres, cajas, envíos, publicidad…) para que Insights muestre la
-- caja del período: lo cobrado menos lo gastado.
-- ============================================================

create table if not exists gastos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null default ((now() at time zone 'America/Argentina/Buenos_Aires')::date),
  concepto text not null check (char_length(concepto) between 1 and 120),
  categoria text not null default 'materia_prima' check (char_length(categoria) between 1 and 40),
  monto numeric(12, 2) not null check (monto > 0),
  notas text,
  creado timestamptz not null default now()
);
create index if not exists gastos_fecha_idx on gastos (fecha desc);

-- Solo el servidor (service role) la lee y escribe
alter table gastos enable row level security;
