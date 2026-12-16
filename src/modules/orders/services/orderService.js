// src/modules/orders/services/orderService.js
import { supabase } from "../../../config/supabase";
import { armarDetalleRpc } from "../utils/detalleRpc";

/**
 * Aplica al query los filtros de estado, rango de fechas y vendedor
 * compartidos entre el listado paginado y la búsqueda de pedido adyacente
 * (siguiente/anterior), para que ambos recorran exactamente el mismo
 * subconjunto de pedidos.
 *
 * `campoFecha` decide si el rango de fechas filtra por `fecha_pedido`
 * (default) o por `fecha_entrega`, para poder acotar por cuándo se creó el
 * pedido o por cuándo se entregó sin duplicar los controles de filtro.
 */
function aplicarFiltrosPedidos(query, filtros = {}) {
  const { estado, fechaDesde, fechaHasta, vendedorId, campoFecha, conSaldo } =
    filtros;
  const columnaFecha = campoFecha === "fecha_entrega" ? "fecha_entrega" : "fecha_pedido";

  if (estado) query = query.eq("estado", estado);
  if (vendedorId) query = query.eq("vendedor_id", vendedorId);
  // Pedidos vigentes que aún no se han pagado por completo (cartera).
  if (conSaldo) query = query.gt("saldo_pendiente", 0).neq("estado", "anulado");
  if (fechaDesde) query = query.gte(columnaFecha, `${fechaDesde}T00:00:00`);
  if (fechaHasta) query = query.lte(columnaFecha, `${fechaHasta}T23:59:59.999`);

  return query;
}

// SQLSTATE con que editar_pedido_transaccional pide confirmar la devolución
// del exceso abonado cuando el nuevo total baja de lo pagado.
const CODIGO_REQUIERE_CONFIRMACION_DEVOLUCION = "PD001";

export const orderService = {
  async getPedidosPaginados(page = 1, limit = 10, searchTerm = "", filtros = {}) {
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    let query = supabase
      .from("pedidos_cabecera")
      .select(
        `
        *,
        clientes ( razon_social, primer_nombre, primer_apellido, numero_identificacion, direccion, tipo_identificacion ),
        vendedor:perfiles ( nombre_completo )
      `,
        { count: "exact" },
      )
      .is("eliminado", null)
      .order("creado", { ascending: false });

    if (searchTerm) {
      query = query.ilike("numero_pedido", `%${searchTerm}%`);
    }

    query = aplicarFiltrosPedidos(query, filtros);

    const { data, error, count } = await query.range(from, to);
    if (error) throw error;

    return { data, total: count, totalPages: Math.ceil(count / limit) };
  },

  /**
   * Crea un pedido de forma atómica mediante la función RPC
   * `crear_pedido_transaccional`. Toda la validación de stock, el cálculo
   * de precios y el consecutivo se resuelven en el servidor dentro de una
   * única transacción, evitando condiciones de carrera entre vendedores
   * concurrentes y evitando confiar en precios enviados por el cliente.
   *
   * @param {Object} cabeceraData - { cliente_id, vendedor_id, notas, fecha_pedido? }
   *   `fecha_pedido` ("YYYY-MM-DD") solo para un día anterior; sin ella el
   *   pedido queda con la fecha de hoy. El servidor solo la acepta a
   *   soporte/gerencia y nunca futura.
   * @param {Array} detallesData - [{ producto_id, cantidad, tipo_precio, tipo_precio_id }, ...]
   * @param {Array<{metodo_pago_id: string|null, monto: number}>} [pagos] solo
   *   la venta directa (cajera) nace entregada y cobra el total al crearse.
   */
  async crearPedido(cabeceraData, detallesData, pagos = null) {
    const detallesParaRpc = detallesData.map(armarDetalleRpc);

    const { data, error } = await supabase.rpc("crear_pedido_transaccional", {
      p_cliente_id: cabeceraData.cliente_id,
      p_vendedor_id: cabeceraData.vendedor_id,
      p_notas: cabeceraData.notas || null,
      p_detalles: detallesParaRpc,
      ...(pagos && { p_pagos: pagos }),
      ...(cabeceraData.fecha_pedido && { p_fecha_pedido: cabeceraData.fecha_pedido }),
    });

    if (error) {
      // Postgres RAISE EXCEPTION llega aquí como error.message
      throw new Error(error.message || "Error al crear el pedido.");
    }

    return data;
  },

  /**
   * Edita un pedido pendiente (productos, cantidades, notas) de forma
   * atómica mediante la función RPC `editar_pedido_transaccional`. Igual
   * que crear, el precio/IVA/INC de cada línea se recalcula en el
   * servidor desde `productos` — nunca se confía en lo que mande el
   * cliente. Rechaza pedidos que ya no estén 'pendiente'.
   *
   * Si el nuevo total queda por debajo de lo ya abonado, el servidor rechaza
   * la edición con SQLSTATE PD001 hasta que se confirme la devolución de la
   * diferencia: en ese caso se lanza un error con `requiereConfirmacion` y
   * `montoDevolucion`, y quien llama repite con `confirmarDevolucion: true`.
   *
   * @param {string} pedidoId
   * @param {{ notas?: string, detalles: Array<{producto_id: string, cantidad: number, tipo_precio?: string, tipo_precio_id?: string|null}>, confirmarDevolucion?: boolean }} data
   */
  async editarPedido(
    pedidoId,
    { notas, detalles, confirmarDevolucion = false },
  ) {
    const detallesParaRpc = detalles.map(armarDetalleRpc);

    const { data, error } = await supabase.rpc("editar_pedido_transaccional", {
      p_pedido_id: pedidoId,
      p_notas: notas || null,
      p_detalles: detallesParaRpc,
      ...(confirmarDevolucion && { p_confirmar_devolucion: true }),
    });

    if (error) {
      const err = new Error(error.message || "Error al editar el pedido.");
      if (error.code === CODIGO_REQUIERE_CONFIRMACION_DEVOLUCION) {
        err.requiereConfirmacion = true;
        err.montoDevolucion = Number(error.details) || 0;
      }
      throw err;
    }

    return data;
  },

  /**
   * Obtiene los pedidos en estado 'pendiente' disponibles para asignar a
   * una orden de despacho. Sin paginación a propósito: el despachador
   * necesita ver el universo completo de pendientes para armar la ruta,
   * no una porción de 10 en 10.
   */
  async getPedidosPendientes() {
    const { data, error } = await supabase
      .from("pedidos_cabecera")
      .select(
        `
        id,
        numero_pedido,
        total,
        notas,
        clientes ( razon_social, primer_nombre, primer_apellido ),
        vendedor:perfiles ( nombre_completo )
      `,
      )
      .eq("estado", "pendiente")
      .is("eliminado", null)
      .order("creado", { ascending: true }); // FIFO: los más antiguos primero

    if (error) {
      throw new Error(`Error al obtener pedidos pendientes: ${error.message}`);
    }

    return data || [];
  },

  async getPedidoCompleto(id) {
    const { data, error } = await supabase
      .from("pedidos_cabecera")
      .select(
        `
        *,
        clientes (*),
        vendedor:perfiles (*),
        detalles:pedidos_detalle (
          *,
          producto:productos (codigo, nombre),
          tipo:tipos_precio (nombre)
        ),
        pagos ( id, tipo, monto, creado, metodo:metodos_pago ( nombre, es_efectivo ) )
      `,
      )
      .eq("id", id)
      .single();

    if (error) throw error;

    // pedidos_detalle.cantidad es NUMERIC: PostgREST lo serializa como
    // string para no perder precisión, igual que ya pasa con
    // precio_unitario/subtotal_linea. Se normaliza acá (no en cada
    // consumidor) para que cantidad + delta, etc. no termine concatenando
    // texto en vez de sumar.
    return {
      ...data,
      detalles: (data.detalles || []).map((d) => ({
        ...d,
        cantidad: Number(d.cantidad),
      })),
    };
  },

  /**
   * Busca el pedido inmediatamente anterior o siguiente a `creadoActual`
   * respetando el mismo orden (`creado` descendente) y los mismos filtros
   * de búsqueda/estado/fecha/vendedor que el listado, para que la
   * navegación siguiente/anterior desde el detalle de un pedido recorra
   * exactamente el mismo conjunto que el usuario tenía filtrado en la
   * tabla. "anterior" = fila de arriba (más reciente), "siguiente" = fila
   * de abajo (más antigua).
   *
   * @param {{ creadoActual: string, direccion: "anterior"|"siguiente", searchTerm?: string, filtros?: Object }} params
   */
  async getPedidoAdyacente({
    creadoActual,
    direccion,
    searchTerm = "",
    filtros = {},
  }) {
    let query = supabase
      .from("pedidos_cabecera")
      .select("id")
      .is("eliminado", null);

    if (searchTerm) {
      query = query.ilike("numero_pedido", `%${searchTerm}%`);
    }
    query = aplicarFiltrosPedidos(query, filtros);

    if (direccion === "anterior") {
      query = query.gt("creado", creadoActual).order("creado", { ascending: true });
    } else {
      query = query.lt("creado", creadoActual).order("creado", { ascending: false });
    }

    const { data, error } = await query.limit(1).maybeSingle();
    if (error) throw new Error("Error al buscar el pedido adyacente: " + error.message);
    return data;
  },

  /**
   * Corrige la fecha de entrega de un pedido ya entregado, vía RPC
   * `actualizar_fecha_entrega_pedido`. Solo gerencia/soporte pueden
   * llamarla (el RPC lo valida en el servidor); el trigger de auditoría
   * de pedidos_cabecera deja registrado el antes/después en `auditoria`,
   * visible en el historial del pedido.
   *
   * @param {string} pedidoId
   * @param {Date|string} fechaEntrega
   */
  async actualizarFechaEntrega(pedidoId, fechaEntrega) {
    const { data, error } = await supabase.rpc("actualizar_fecha_entrega_pedido", {
      p_pedido_id: pedidoId,
      p_fecha_entrega: fechaEntrega instanceof Date ? fechaEntrega.toISOString() : fechaEntrega,
    });

    if (error) {
      throw new Error(error.message || "Error al corregir la fecha de entrega.");
    }

    return data;
  },

  /**
   * Historial de cambios de un pedido (quién y cuándo lo actualizó),
   * leído de la tabla genérica `auditoria` que ya usa el trigger
   * `registrar_auditoria` (mismo mecanismo que perfiles/roles). Se acota
   * al pedido puntual porque la RLS de `auditoria` ya filtra por lo que
   * el usuario puede ver, no hace falta filtrar más acá.
   *
   * @param {string} pedidoId
   */
  async obtenerHistorialPedido(pedidoId) {
    const { data, error } = await supabase
      .from("auditoria")
      .select("id, operacion, datos_anteriores, datos_nuevos, usuario_id, creado")
      .eq("tabla", "pedidos_cabecera")
      .eq("registro_id", pedidoId)
      .order("creado", { ascending: false });

    if (error) {
      throw new Error(`Error al obtener el historial del pedido: ${error.message}`);
    }

    const usuarioIds = [...new Set((data || []).map((r) => r.usuario_id).filter(Boolean))];
    let perfilesPorId = {};
    if (usuarioIds.length > 0) {
      const { data: perfiles } = await supabase
        .from("perfiles")
        .select("id, nombre_completo")
        .in("id", usuarioIds);
      perfilesPorId = Object.fromEntries((perfiles || []).map((p) => [p.id, p.nombre_completo]));
    }

    return (data || []).map((registro) => ({
      ...registro,
      usuarioNombre: perfilesPorId[registro.usuario_id] || null,
    }));
  },

  /**
   * Despacho (más reciente) al que fue asignado el pedido, para mostrar su
   * número en el detalle. Devuelve `null` si el pedido nunca se asignó a
   * una ruta o si la RLS de despachos_pedidos no deja ver la fila (ver
   * política `despachos_pedidos_select_operativo`).
   *
   * @param {string} pedidoId
   */
  async obtenerDespachoDePedido(pedidoId) {
    const { data, error } = await supabase
      .from("despachos_pedidos")
      .select("despachos ( id, codigo_despacho, estado )")
      .eq("pedido_id", pedidoId)
      .order("creado_en", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      throw new Error(`Error al obtener el despacho del pedido: ${error.message}`);
    }

    return data?.despachos || null;
  },

  /**
   * Anula un pedido mediante la función RPC `anular_pedido_transaccional`.
   * A diferencia del update directo que reemplazó, esta función devuelve al
   * stock las cantidades del pedido ('pendiente', 'despachado' o
   * 'entregado'), evitando que quede descontado para siempre en
   * `productos.disponible`. Uno 'devuelto' ya lo devolvió al
   * rechazarse en la entrega.
   */
  async anularPedido(id, motivoAnulacion) {
    const { data, error } = await supabase.rpc("anular_pedido_transaccional", {
      p_pedido_id: id,
      p_motivo: motivoAnulacion,
    });

    if (error) {
      throw new Error(error.message || "Error al anular el pedido.");
    }

    return data;
  },

  /**
   * Entrega un pedido pendiente sin pasarlo por un despacho (cliente que
   * recoge, entrega sin ruta), vía RPC `entregar_pedido_sin_despacho`. Igual
   * que una entrega en ruta: el servidor cobra el saldo (exacto) y marca la
   * fecha de entrega; la factura automática la dispara el trigger del pedido.
   *
   * @param {string} pedidoId
   * @param {Array<{metodo_pago_id: string|null, monto: number}>|null} [pagos]
   *   cobro del saldo; null = el servidor lo cobra en efectivo si la empresa
   *   no usa métodos de pago.
   */
  async entregarSinDespacho(pedidoId, pagos = null) {
    const { data, error } = await supabase.rpc("entregar_pedido_sin_despacho", {
      p_pedido_id: pedidoId,
      ...(pagos && { p_pagos: pagos }),
    });

    if (error) {
      throw new Error(error.message || "Error al entregar el pedido.");
    }

    return data;
  },

  /**
   * Factura un pedido entregado en IngeFact (DIAN), o anula su factura con
   * una nota crédito, vía la Edge Function enviar-factura-ingefact. Es la
   * vía manual (soporte/gerencia) para facturar con la opción automática apagada o
   * reintentar una operación automática que falló. La llamada a la API
   * externa (con su propia API key) vive solo ahí, nunca en el frontend;
   * esta función solo dispara la acción y propaga el mensaje de negocio si
   * falla (pedido no entregado, ya facturado, cliente sin correo, etc.).
   *
   * @param {string} pedidoId
   * @param {"facturar"|"anular"} [accion]
   */
  async enviarFacturaIngefact(pedidoId, accion = "facturar") {
    const { data, error } = await supabase.functions.invoke(
      "enviar-factura-ingefact",
      { body: { pedido_id: pedidoId, accion } },
    );

    if (error)
      throw new Error(
        "Error de conexión con el servidor al enviar la factura.",
      );
    if (data?.error) throw new Error(data.error);

    return data;
  },
};
