// Experimental surfaces (Sanctuary, reflections, research, check-ins, Labs, the prototype page) belong to the simulated demo. They are
// hidden unless TEND_EXPERIMENTAL=1 is set explicitly (fail closed: unset, or TEND_DEMO alone, shows nothing). Never set it in a customer or
// beta deployment (docs/deployment-checklist.md). Each route answers 404 from its own layout.tsx (Next skips the proxy for prefetches).

export const experimentalEnabled = () => process.env.TEND_EXPERIMENTAL === "1";
