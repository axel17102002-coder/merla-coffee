-- ============================================================
-- Merla Coffee — Migración: categorías propias de productos
-- Pegar TODO en: Supabase → SQL Editor → New query → Run
-- Es idempotente: se puede correr más de una vez sin romper nada.
--
-- POR QUÉ: además de 'cafe_bolsa' y 'merch' (tazas y otros), el panel deja
-- crear categorías con el nombre que se quiera ("Packs y regalos"), que la
-- tienda muestra en su propia pestaña. Antes la columna solo aceptaba esas dos.
-- ============================================================

alter table productos drop constraint if exists productos_categoria_check;
alter table productos add constraint productos_categoria_check
  check (categoria is null or char_length(categoria) between 1 and 40);

comment on column productos.categoria is
  'Solo para productos ''simple'': ''cafe_bolsa'' (café en bolsa), ''merch'' (tazas y otros) o el nombre de una categoría propia (ej. ''Packs y regalos''). Null en los cafés.';
