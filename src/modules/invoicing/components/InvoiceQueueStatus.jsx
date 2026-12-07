import { Power, PowerOff } from "lucide-react";
import { formatearMoneda } from "../../payments/utils/paymentLines";

const PERIODO = { diaria: "de hoy", mensual: "del mes" };

/**
 * Estado general de la facturación automática: si está encendida y cuánto
 * va consumido del límite del periodo (lo que decide si los nuevos pedidos
 * entregados se envían solos o caen en «Por límite»).
 */
export const InvoiceQueueStatus = ({ automatica, limite }) => {
  const conLimite = limite?.tipo && limite.tipo !== "ilimitada" && limite.consumido !== null;
  const porcentaje = conLimite && limite.valor > 0 ? Math.round((limite.consumido / limite.valor) * 100) : null;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-6 text-sm bg-white border border-slate-200 rounded-xl px-4 py-3">
      <div className={`flex items-center gap-2 font-medium ${automatica ? "text-emerald-700" : "text-slate-500"}`}>
        {automatica ? <Power className="h-4 w-4" /> : <PowerOff className="h-4 w-4" />}
        Facturación automática {automatica ? "encendida" : "apagada"}
      </div>
      {conLimite && (
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <span className="text-slate-600 shrink-0">
            Límite {PERIODO[limite.tipo] || ""}: <strong>{formatearMoneda(limite.consumido)}</strong> de{" "}
            {formatearMoneda(limite.valor)}
          </span>
          <div className="h-2 flex-1 max-w-48 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${porcentaje >= 100 ? "bg-amber-500" : "bg-emerald-500"}`}
              style={{ width: `${Math.min(porcentaje, 100)}%` }}
            />
          </div>
          <span className="text-xs text-slate-500 shrink-0">{porcentaje} %</span>
        </div>
      )}
    </div>
  );
};
