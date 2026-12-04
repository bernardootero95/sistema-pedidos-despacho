import { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "./useAuth";
import { SuscripcionContext } from "./SuscripcionContext";
import { suscripcionService } from "../modules/subscription/services/suscripcionService";

// La fecha límite puede vencer con la app abierta: se vuelve a consultar
// cada tanto y al regresar a la pestaña.
const INTERVALO_REFRESCO_MS = 15 * 60 * 1000;

/**
 * Estado de la mensualidad para decidir qué mostrar (banner de aviso o
 * pantalla de servicio suspendido). El bloqueo real lo hace el servidor
 * (obtener_rol_actual), así que si esta copia falla o queda desactualizada
 * solo se pierde el mensaje, no la protección. Sin sesión o con error se
 * asume al día.
 */
export const SuscripcionProvider = ({ children }) => {
  const { user } = useAuth();
  const [estado, setEstado] = useState(null);

  const recargar = useCallback(
    () =>
      suscripcionService
        .obtenerEstado()
        .then(setEstado)
        .catch((error) => console.error("No se pudo cargar la mensualidad:", error)),
    [],
  );

  const hayUsuario = !!user;
  useEffect(() => {
    if (!hayUsuario) return;
    recargar();
    const intervalo = setInterval(recargar, INTERVALO_REFRESCO_MS);
    const alVolver = () => document.visibilityState === "visible" && recargar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [hayUsuario, recargar]);

  // Sin sesión se ignora lo último cargado (sin reiniciar el estado en el efecto).
  const value = useMemo(
    () => ({ estado: hayUsuario ? estado : null, recargar }),
    [hayUsuario, estado, recargar],
  );

  return <SuscripcionContext.Provider value={value}>{children}</SuscripcionContext.Provider>;
};
