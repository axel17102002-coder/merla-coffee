-- ============================================================
-- Merla Coffee — Migración: ajustar el monto cobrado de un pedido
-- Pegar TODO en: Supabase → SQL Editor → New query → Run
-- Es idempotente: se puede correr más de una vez sin romper nada.
--
-- POR QUÉ: a veces se cobra distinto de lo que dice el pedido (un cupón que
-- se olvidó, un descuento a una conocida). El panel guarda el monto real y
-- deja anotada la diferencia y el motivo, para que el total, Insights y la
-- ganancia cuenten lo que de verdad entró.
-- ============================================================

alter table pedidos add column if not exists ajuste integer not null default 0;
alter table pedidos add column if not exists ajuste_motivo text;

comment on column pedidos.ajuste is
  'Diferencia entre lo cobrado y lo que calculó el pedido (negativo = descuento a mano). Ya está aplicada en total.';
