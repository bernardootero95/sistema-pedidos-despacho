import { useContext } from "react";
import { SuscripcionContext } from "./SuscripcionContext";

export const useSuscripcion = () => {
  const context = useContext(SuscripcionContext);
  if (!context) {
    throw new Error("useSuscripcion debe ser usado dentro de un SuscripcionProvider");
  }
  return context;
};
