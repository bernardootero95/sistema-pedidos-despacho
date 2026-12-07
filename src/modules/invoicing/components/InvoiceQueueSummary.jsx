import { AlertTriangle, Clock, Gauge, FileQuestion } from "lucide-react";
import { CATEGORIAS_COLA } from "../utils/colaFacturacion";
import { formatearMoneda } from "../../payments/utils/paymentLines";

const ICONOS = {
  atencion: AlertTriangle,
  en_cola: Clock,
  limite: Gauge,
  sin_intento: FileQuestion,
};

const TONOS = {
  rojo: { activo: "border-red-400 ring-2 ring-red-100 bg-red-50", icono: "text-red-600", numero: "text-red-700" },
  azul: { activo: "border-blue-400 ring-2 ring-blue-100 bg-blue-50", icono: "text-blue-600", numero: "text-blue-700" },
  ambar: { activo: "border-amber-400 ring-2 ring-amber-100 bg-amber-50", icono: "text-amber-600", numero: "text-amber-700" },
  gris: { activo: "border-slate-400 ring-2 ring-slate-100 bg-slate-100", icono: "text-slate-500", numero: "text-slate-700" },
};

/**
 * Tarjetas con la cantidad y el monto de cada categoría de la cola. Hacen
 * de pestañas: al elegir una se lista esa categoría.
 */
export const InvoiceQueueSummary = ({ resumen, categoria, onCategoriaChange }) => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
    {CATEGORIAS_COLA.map((cat) => {
      const Icono = ICONOS[cat.clave];
      const tono = TONOS[cat.tono];
      const datos = resumen?.[cat.clave];
      const activa = cat.clave === categoria;
      return (
        <button
          key={cat.clave}
          type="button"
          onClick={() => onCategoriaChange(cat.clave)}
          aria-pressed={activa}
          className={`text-left bg-white border rounded-xl p-3 sm:p-4 transition-all hover:border-slate-300 ${
            activa ? tono.activo : "border-slate-200"
          }`}
        >
          <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-600">
            <Icono className={`h-4 w-4 shrink-0 ${tono.icono}`} />
            {cat.titulo}
          </div>
          <div className={`text-2xl font-bold mt-1 ${tono.numero}`}>{datos ? datos.cantidad : "—"}</div>
          <div className="text-xs text-slate-500">{datos ? formatearMoneda(datos.monto) : " "}</div>
        </button>
      );
    })}
  </div>
);
