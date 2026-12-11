import { useState } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/useAuth";
import { useSuscripcion } from "../../context/useSuscripcion";
import { SuscripcionBanner } from "../../modules/subscription/components/SuscripcionBanner";
import { ServicioSuspendidoScreen } from "../../modules/subscription/components/ServicioSuspendidoScreen";
import { tenantConfig } from "../../config/tenant";
import { TenantLogo } from "../brand/TenantLogo";
import { Footer } from "./Footer"; // <-- Asegúrate de ajustar esta ruta donde hayas guardado Footer.jsx
import { ProfileMenu } from "./ProfileMenu";
import { SidebarMenu } from "./SidebarMenu";
import { MENU_ITEMS, getMenuVisible } from "./menuItems";
import { LogOut, Menu, X } from "lucide-react";

export const MainLayout = () => {
  const { user, logout } = useAuth();
  const { estado: suscripcion, recargar: recargarSuscripcion } = useSuscripcion();
  const navigate = useNavigate();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const visibleMenuItems = getMenuVisible(
    MENU_ITEMS,
    user?.rol,
    user?.permisosAdicionales,
  );

  // Soporte nunca se bloquea: es quien reactiva la empresa.
  if (suscripcion?.bloqueado && user?.rol !== "soporte") {
    return (
      <ServicioSuspendidoScreen
        mensaje={suscripcion.mensaje}
        onReintentar={recargarSuscripcion}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden relative">
      {/* Overlay Móvil */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-950/60 z-40 md:hidden backdrop-blur-sm transition-opacity"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`
        fixed md:static inset-y-0 left-0 z-50
        w-64 bg-slate-900 text-slate-300 flex flex-col border-r border-slate-800 shrink-0
        transform transition-transform duration-300 ease-in-out
        ${isMobileMenuOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full md:translate-x-0"}
      `}
      >
        <div className="p-4 flex items-center justify-between bg-slate-950/50 border-b border-slate-800">
          <div className="flex items-center gap-3 overflow-hidden">
            {/* Fondo blanco: los logos suelen estar pensados para fondo claro
                y el sidebar es oscuro. */}
            <div className="w-10 h-10 p-1 bg-white text-primary rounded-lg shrink-0 flex items-center justify-center overflow-hidden">
              <TenantLogo className="w-full h-full" iconClassName="w-6 h-6" />
            </div>
            <div className="overflow-hidden">
              <h1 className="font-bold text-white text-sm truncate">
                {tenantConfig.name}
              </h1>
              <p className="text-[11px] text-slate-400 truncate">Operaciones</p>
            </div>
          </div>
          <button
            onClick={() => setIsMobileMenuOpen(false)}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg md:hidden"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          <div className="text-[10px] font-bold uppercase text-slate-500 px-3 mb-2 tracking-wider">
            Módulos del Sistema
          </div>
          <SidebarMenu
            items={visibleMenuItems}
            onNavigate={() => setIsMobileMenuOpen(false)}
          />
        </nav>

        <div className="p-4 bg-slate-950/50 border-t border-slate-800 flex items-center justify-between">
          <div className="overflow-hidden pr-2">
            <p className="text-sm font-bold text-white truncate">
              {user?.nombre_completo}
            </p>
            <span className="inline-block px-2 py-0.5 mt-1 bg-slate-800 text-primary-light text-[10px] font-semibold rounded uppercase tracking-wider">
              {user?.rol}
            </span>
          </div>
          <button
            onClick={handleLogout}
            title="Cerrar Sesión"
            className="p-2.5 text-slate-400 hover:text-red-400 hover:bg-slate-800 rounded-lg transition-colors shrink-0"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </aside>

      {/* Contenido Principal */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Header Superior */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between shadow-sm shrink-0 z-10">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Abrir menú de navegación"
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg md:hidden focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <Menu className="w-6 h-6" />
            </button>
            <h2 className="text-sm font-bold text-slate-800 hidden sm:block">
              Panel de Control Operativo
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right hidden sm:block">
              <p className="text-xs font-bold text-slate-900">
                {user?.nombre_completo}
              </p>
              <p className="text-[10px] text-slate-500 uppercase">
                {user?.rol}
              </p>
            </div>
            <ProfileMenu />
          </div>
        </header>

        <div className="shrink-0">
          <SuscripcionBanner estado={suscripcion} />
        </div>

        {/* Área de scroll principal modificada para incluir el Footer */}
        <main className="flex-1 overflow-y-auto bg-slate-50 flex flex-col">
          {/* El contenido de las páginas ocupa el espacio flexible */}
          <div className="p-4 sm:p-6 flex-1">
            <Outlet />
          </div>

          {/* Inyección del Footer al final del scroll */}
        </main>
        <div className="shrink-0 z-10">
          <Footer />
        </div>
      </div>
    </div>
  );
};
