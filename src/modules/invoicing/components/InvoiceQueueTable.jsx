import { Link } from "react-router-dom";
import { Calendar } from "lucide-react";
import { FacturaIngefactControl } from "../../orders/components/FacturaIngefactControl";
import { describirMotivoCola } from "../utils/colaFacturacion";
import { formatearMoneda } from "../../payments/utils/paymentLines";

const formatearFecha = (fecha) =>
  fecha
    ? new Date(fecha).toLocaleString("es-CO", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

const EnlacePedido = ({ fila }) => (
  <Link to={`/orders/${fila.id}`} className="font-semibold text-primary hover:underline">
    #{fila.numero_pedido}
  </Link>
);

/**
 * Listado de una categoría de la cola: tarjetas en móvil, tabla en
 * escritorio. La acción manual (con su doble confirmación) solo se ofrece
 * en las categorías donde la cola automática no va a actuar.
 */
export const InvoiceQueueTable = ({ filas, conAccion, onActualizado }) => {
  const accion = (fila) =>
    conAccion ? <FacturaIngefactControl pedido={fila} onActualizado={onActualizado} variante="fila" /> : null;

  return (
    <>
      <div className="md:hidden space-y-3">
        {filas.map((fila) => (
          <div key={fila.id} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-2">
            <div className="flex justify-between items-start gap-3">
              <div className="min-w-0">
                <EnlacePedido fila={fila} />
                <p className="text-sm text-slate-700 truncate">{fila.cliente || "—"}</p>
                <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                  <Calendar className="h-3 w-3" />
                  {formatearFecha(fila.fecha_entrega)}
                </p>
              </div>
              <span className="font-semibold text-slate-800 shrink-0">{formatearMoneda(fila.total)}</span>
            </div>
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded-lg p-2">
              {describirMotivoCola(fila)}
            </p>
            {accion(fila)}
          </div>
        ))}
      </div>

      <div className="hidden md:block overflow-x-auto bg-white border border-slate-200 rounded-xl">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-sm">
              <th className="px-4 py-3 font-medium">Pedido</th>
              <th className="px-4 py-3 font-medium">Cliente</th>
              <th className="px-4 py-3 font-medium">Entrega</th>
              <th className="px-4 py-3 font-medium text-right">Total</th>
              <th className="px-4 py-3 font-medium">Motivo</th>
              {conAccion && <th className="px-4 py-3 font-medium text-right">Acción</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filas.map((fila) => (
              <tr key={fila.id} className="hover:bg-slate-50/60 align-top">
                <td className="px-4 py-3 whitespace-nowrap">
                  <EnlacePedido fila={fila} />
                </td>
                <td className="px-4 py-3 text-slate-700 max-w-56 truncate">{fila.cliente || "—"}</td>
                <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{formatearFecha(fila.fecha_entrega)}</td>
                <td className="px-4 py-3 text-right font-medium text-slate-800 whitespace-nowrap">
                  {formatearMoneda(fila.total)}
                </td>
                <td className="px-4 py-3 text-slate-600 min-w-64">{describirMotivoCola(fila)}</td>
                {conAccion && <td className="px-4 py-3 text-right">{accion(fila)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};
