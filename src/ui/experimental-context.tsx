"use client";
import { createContext, useContext } from "react";

// Whether the demo-only pages are served (src/lib/experimental.ts reads the server's environment, so a server layout passes it down).
// Default false: a component rendered outside that layout links to nothing experimental.
const Ctx = createContext(false);
export const ExperimentalProvider = Ctx.Provider;
export const useExperimental = () => useContext(Ctx);
