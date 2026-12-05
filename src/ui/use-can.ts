import { can, type Need } from "@/lib/can";
import { useStore } from "@/lib/store";

/** Whether the viewer may act on this kind of control: signed in, not the read-only demo, and the member's role allows `need`. */
export const useCan = (need: Need) => useStore((s) => !!s.viewer?.canAct && !s.viewer.readOnly && can(s.viewer, need));
