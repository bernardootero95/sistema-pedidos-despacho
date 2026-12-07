-- ============================================================================
-- RLS: evaluar el rol y el usuario una sola vez por consulta
-- ============================================================================
-- Las políticas llamaban obtener_rol_actual() y auth.uid() directamente. Así
-- Postgres las evalúa POR CADA FILA: obtener_rol_actual() hace un join
-- perfiles+roles y, desde el aviso/bloqueo por mensualidad (2026-12-04),
-- también consulta suscripcion. En LA30 (11 mil pedidos) contar los pedidos o
-- traer una página de 20 tardaba 1,1 s para gerencia y 2,7 s para un
-- vendedor, y la lista de pedidos hace las dos cosas en cada carga.
--
-- Envolviéndolas en (SELECT …) Postgres las calcula una vez (InitPlan) y
-- reusa el valor: medido en LA30, 1.100 ms → 13 ms y 2.726 ms → 6 ms, con
-- los mismos resultados. Es el patrón recomendado por Supabase para RLS.
--
-- Se reescriben todas las políticas de public en el lugar (ALTER POLICY
-- conserva nombre, comando y roles); las ya envueltas no se tocan, así que
-- correr la migración de nuevo no cambia nada.
--
-- Políticas nuevas: escribir (SELECT obtener_rol_actual()) y
-- (SELECT auth.uid()) desde el principio.
-- ============================================================================

DO $$
DECLARE
  v_politica RECORD;
  v_using TEXT;
  v_check TEXT;
  v_sql TEXT;
BEGIN
  FOR v_politica IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
  LOOP
    v_using := regexp_replace(
      regexp_replace(v_politica.qual, '(?<!SELECT )obtener_rol_actual\(\)', '(SELECT obtener_rol_actual())', 'g'),
      '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');
    v_check := regexp_replace(
      regexp_replace(v_politica.with_check, '(?<!SELECT )obtener_rol_actual\(\)', '(SELECT obtener_rol_actual())', 'g'),
      '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');

    IF v_using IS NOT DISTINCT FROM v_politica.qual
       AND v_check IS NOT DISTINCT FROM v_politica.with_check THEN
      CONTINUE;
    END IF;

    v_sql := format('ALTER POLICY %I ON %I.%I', v_politica.policyname, v_politica.schemaname, v_politica.tablename);
    IF v_using IS NOT NULL THEN
      v_sql := v_sql || format(' USING (%s)', v_using);
    END IF;
    IF v_check IS NOT NULL THEN
      v_sql := v_sql || format(' WITH CHECK (%s)', v_check);
    END IF;

    EXECUTE v_sql;
  END LOOP;
END;
$$;
