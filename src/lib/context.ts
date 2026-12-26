import { createContext, useContext } from "react";
import type { AppActions } from "./actions";

export const ActionsContext = createContext<AppActions | null>(null);

export function useActions(): AppActions {
  const context = useContext(ActionsContext);
  if (!context) throw new Error("useActions must be used inside <ActionsContext.Provider>.");
  return context;
}
