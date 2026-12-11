import {
  LayoutDashboard,
  ShoppingCart,
  Truck,
  Users,
  Package,
  UserCog,
  MapPin,
  FileBarChart,
  Handshake,
  ShoppingBag,
  Tag,
  Contact,
  Settings,
  Wallet,
  TrendingUp,
  PackageSearch,
  PiggyBank,
  Building2,
  BookOpen,
  FileText,
  Boxes,
  Warehouse,
  ClipboardCheck,
  PackageCheck,
  Tags,
  ReceiptText,
} from "lucide-react";
import { ROLES_MODULO } from "../../config/roles";
import { PERMISOS, tieneAcceso } from "../../config/permisos";

/**
 * Estructura del menú lateral. Cada entrada es un enlace
 * ({ path, label, icon, roles, permiso? }) o un grupo desplegable
 * ({ key, label, icon, children }); los grupos no tienen `roles` propios:
 * se muestran si el rol actual ve al menos uno de sus hijos.
 */
export const MENU_ITEMS = [
  {
    path: "/dashboard",
    label: "Panel Principal",
    icon: LayoutDashboard,
    roles: ROLES_MODULO.DASHBOARD,
  },
  {
    path: "/pedidos",
    label: "Toma de Pedidos",
    icon: ShoppingCart,
    roles: ROLES_MODULO.PEDIDOS,
  },
  {
    path: "/cotizaciones",
    label: "Cotizaciones",
    icon: FileText,
    roles: ROLES_MODULO.COTIZACIONES,
  },
  {
    path: "/despachos",
    label: "Órdenes de Despacho",
    icon: Truck,
    roles: ROLES_MODULO.DESPACHOS,
  },
  {
    path: "/facturacion/cola",
    label: "Cola de Facturación",
    icon: ReceiptText,
    roles: ROLES_MODULO.COLA_FACTURACION,
  },
  {
    path: "/despachos/mi-ruta",
    label: "Mi Ruta de Hoy",
    icon: MapPin,
    roles: ROLES_MODULO.MI_RUTA,
  },
  {
    path: "/productos",
    label: "Catálogo de Productos",
    icon: Package,
    roles: ROLES_MODULO.PRODUCTOS,
    permiso: PERMISOS.PRODUCTOS_CONSULTAR,
  },
  {
    path: "/compras",
    label: "Compras",
    icon: ShoppingBag,
    roles: ROLES_MODULO.COMPRAS,
  },
  {
    key: "bodega",
    label: "Bodega",
    icon: Warehouse,
    children: [
      {
        path: "/bodega/inventario",
        label: "Inv. por Rango",
        icon: Boxes,
        roles: ROLES_MODULO.INFORMES,
      },
      {
        path: "/bodega/inventario-actual",
        label: "Inv. Actual",
        icon: PackageCheck,
        roles: ROLES_MODULO.INFORMES,
      },
      {
        path: "/bodega/toma-fisica",
        label: "Toma Física",
        icon: ClipboardCheck,
        roles: ROLES_MODULO.TOMA_FISICA,
      },
    ],
  },
  {
    key: "terceros",
    label: "Terceros",
    icon: Contact,
    children: [
      {
        path: "/clientes",
        label: "Clientes",
        icon: Users,
        roles: ROLES_MODULO.CLIENTES,
      },
      {
        path: "/proveedores",
        label: "Proveedores",
        icon: Handshake,
        roles: ROLES_MODULO.PROVEEDORES,
      },
    ],
  },
  {
    key: "informes",
    label: "Informes",
    icon: FileBarChart,
    children: [
      {
        path: "/informes/ventas",
        label: "Ventas y Cierre",
        icon: TrendingUp,
        roles: ROLES_MODULO.INFORMES,
      },
      {
        path: "/informes/utilidad",
        label: "Utilidad del Mes",
        icon: PiggyBank,
        roles: ROLES_MODULO.INFORMES,
      },
      {
        path: "/informes/productos",
        label: "Productos por Pedido",
        icon: PackageSearch,
        roles: ROLES_MODULO.INFORMES,
      },
      {
        path: "/informes/lista-precios",
        label: "Lista de Precios",
        icon: Tags,
        roles: ROLES_MODULO.INFORMES,
      },
    ],
  },
  {
    key: "configuracion",
    label: "Configuración",
    icon: Settings,
    children: [
      {
        path: "/datos-empresa",
        label: "Datos Empresa",
        icon: Building2,
        roles: ROLES_MODULO.DATOS_EMPRESA,
      },
      {
        path: "/usuarios",
        label: "Gestión de Personal",
        icon: UserCog,
        roles: ROLES_MODULO.USUARIOS,
      },
      {
        path: "/vehiculos",
        label: "Flota de Vehículos",
        icon: Truck,
        roles: ROLES_MODULO.VEHICULOS,
      },
      {
        path: "/tipos-precio",
        label: "Tipos de Precio",
        icon: Tag,
        roles: ROLES_MODULO.TIPOS_PRECIO,
      },
      {
        path: "/opciones",
        label: "Pagos y Facturación",
        icon: Wallet,
        roles: ROLES_MODULO.OPCIONES,
      },
    ],
  },
  {
    path: "/ayuda",
    label: "Instructivo",
    icon: BookOpen,
    roles: ROLES_MODULO.AYUDA,
  },
];

/**
 * Filtra el menú según el rol y los permisos adicionales del usuario: quita
 * los enlaces que no ve, y de los grupos deja solo los hijos visibles (un
 * grupo sin hijos visibles se omite).
 */
export const getMenuVisible = (items, rol, permisosAdicionales = []) => {
  if (!rol) return [];
  const user = { rol, permisosAdicionales };
  const visible = (item) => tieneAcceso(user, item.roles, item.permiso);

  return items.flatMap((item) => {
    if (item.children) {
      const children = item.children.filter(visible);
      return children.length > 0 ? [{ ...item, children }] : [];
    }
    return visible(item) ? [item] : [];
  });
};
