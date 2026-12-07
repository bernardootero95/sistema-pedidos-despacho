import { useEffect, useRef, useState } from "react";
import { Loader2, ReceiptText, RefreshCw, Search, XCircle, CheckCircle2 } from "lucide-react";
import { usePaginatedList } from "../../../hooks/usePaginatedList";
import { useRealtimeSubscription } from "../../../hooks/useRealtimeSubscription";
import { Pagination } from "../../../components/ui/Pagination";
import { invoiceQueueService } from "../services/invoiceQueueService";
import { CATEGORIA_POR_DEFECTO, getCategoriaCola } from "../utils/colaFacturacion";
import { InvoiceQueueSummary } from "../components/InvoiceQueueSummary";
import { InvoiceQueueStatus } from "../components/InvoiceQueueStatus";
import { InvoiceQueueTable } from "../components/InvoiceQueueTable";

// La cola cambia de a un pedido cada pocos segundos mientras se vacía:
// se agrupan los avisos de Realtime para recargar como mucho una vez en
// este plazo en vez de una vez por factura emitida.
const ESPERA_RECARGA_MS = 3000;

/**
 * Cola de facturación electrónica: qué está resolviendo el sistema solo y
 * qué toca enviar o anular a mano (soporte/gerencia).
 */
export const InvoiceQueuePage = () => {
  // Resumen, estado de la automática y límite llegan en la misma respuesta
  // que la página; usePaginatedList solo guarda filas y totales.
  const [meta, setMeta] = useState(null);

  const {
    items: filas,
    loading,
    error,
    searchTerm,
    setSearchTerm,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    totalPages,
    totalItems,
    filters,
    setFilters,
    reload,
  } = usePaginatedList(async (page, size, search, filtros) => {
    const resultado = await invoiceQueueService.getColaPaginada(
      page,
      size,
      search,
      filtros.categoria || CATEGORIA_POR_DEFECTO,
    );
    setMeta({ resumen: resultado.resumen, automatica: resultado.automatica, limite: resultado.limite });
    return resultado;
  });

  const categoria = getCategoriaCola(filters.categoria || CATEGORIA_POR_DEFECTO);

  const temporizador = useRef(null);
  useEffect(() => () => clearTimeout(temporizador.current), []);
  useRealtimeSubscription(
    "pedidos_cabecera",
    () => {
      clearTimeout(temporizador.current);
      temporizador.current = setTimeout(reload, ESPERA_RECARGA_MS);
    },
    { event: "UPDATE" },
  );

  return (
    <div className="flex flex-col h-full bg-slate-50">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-4 sm:p-6 border-b border-slate-200">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-800 flex items-center gap-2">
            <ReceiptText className="w-6 h-6 text-primary" />
            Cola de Facturación
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Facturas electrónicas pendientes de enviar y lo que el sistema está enviando solo.
          </p>
        </div>
        <button
          type="button"
          onClick={reload}
          disabled={loading}
          className="flex items-center gap-2 border border-slate-300 hover:bg-slate-50 disabled:opacity-60 text-slate-700 px-3 py-2 rounded-lg text-sm font-medium transition-colors"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Actualizar
        </button>
      </div>

      <div className="p-4 sm:p-6 flex-1 flex flex-col gap-4 min-h-0">
        {meta && <InvoiceQueueStatus automatica={meta.automatica} limite={meta.limite} />}

        <InvoiceQueueSummary
          resumen={meta?.resumen}
          categoria={categoria.clave}
          onCategoriaChange={(clave) => setFilters({ categoria: clave })}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-slate-600">{categoria.descripcion}</p>
          <div className="relative w-full sm:max-w-sm shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Buscar pedido, cliente o identificación..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
            />
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-xl flex items-center gap-2">
            <XCircle className="w-5 h-5 shrink-0" />
            <p>{error}</p>
          </div>
        )}

        {loading && filas.length === 0 ? (
          <div className="p-10 text-center text-slate-500 flex justify-center items-center gap-2 bg-white border border-slate-200 rounded-xl">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            Cargando la cola...
          </div>
        ) : filas.length === 0 && !error ? (
          <div className="p-10 text-center bg-white border border-slate-200 rounded-xl flex flex-col items-center gap-2">
            <CheckCircle2 className="h-10 w-10 text-emerald-400" />
            <p className="font-semibold text-slate-700">
              {searchTerm ? "Nada coincide con la búsqueda." : `No hay pedidos en «${categoria.titulo}».`}
            </p>
          </div>
        ) : (
          <>
            <InvoiceQueueTable filas={filas} conAccion={categoria.accionManual} onActualizado={reload} />
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              loading={loading}
              pageSize={pageSize}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[10, 25, 50, 100]}
              totalItems={totalItems}
            />
          </>
        )}
      </div>
    </div>
  );
};
