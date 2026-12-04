"use client";

import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";
import { errorText } from "@/i18n/error-text";
import { call } from "@/lib/store";
import { CardHeader, buttonClass } from "@/ui/primitives";
import { useCan } from "@/ui/use-can";

type Member = { id: string; email: string; role: string; status: "active" | "invited" | "removed" };
const ROLES = ["viewer", "operator", "admin", "owner"] as const;
const input = "h-10 rounded-md border border-border bg-background px-3 text-[14px]";

/** The workspace's members and invitations (/api/v1/members). Shown only to a role that may manage members; the server checks every change again. */
export function Members() {
  const t = useT();
  const g = t.settingsPage.members;
  const allowed = useCan("members");
  const [members, setMembers] = useState<Member[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>("viewer");
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void call<{ members: Member[] }>("/api/v1/members", undefined, "GET").then((r) => { if (live && r.ok) setMembers(r.data.members); });
    return () => { live = false; };
  }, [allowed, round]);
  if (!allowed || !members) return null;
  const run = async (path: string, body: unknown, method: string) => {
    setError(null);
    const r = await call(path, body, method);
    if (!r.ok) setError(errorText(t, r)); else { setEmail(""); setRound((n) => n + 1); }
  };
  return (
    <div className="border-t border-border">
      <CardHeader title={g.title} sub={g.sub} />
      <div className="grid gap-3 px-6 pb-6 text-[14px]">
        <ul className="divide-y divide-border">
          {members.filter((m) => m.status !== "removed").map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate">{m.email}{m.status === "invited" && <span className="text-muted-foreground"> · {g.invited}</span>}</span>
              {m.status === "active" && (
                <select aria-label={g.roleOf(m.email)} className={input} value={m.role} onChange={(e) => void run(`/api/v1/members/${m.id}`, { role: e.target.value }, "PATCH")}>
                  {ROLES.map((r) => <option key={r} value={r}>{g.roles[r]}</option>)}
                </select>
              )}
              <button type="button" className={buttonClass("secondary")} onClick={() => void run(`/api/v1/members/${m.id}`, undefined, "DELETE")}>{m.status === "invited" ? g.revoke : g.remove}</button>
            </li>
          ))}
        </ul>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void run("/api/v1/members", { email: email.trim(), role }, "POST"); }}>
          <input className={`${input} w-64`} type="email" autoComplete="off" aria-label={g.email} placeholder={g.email} value={email} onChange={(e) => setEmail(e.target.value)} />
          <select aria-label={g.role} className={input} value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLES.map((r) => <option key={r} value={r}>{g.roles[r]}</option>)}
          </select>
          <button type="submit" disabled={!email.trim()} className={buttonClass("secondary")}>{g.invite}</button>
        </form>
        {error && <p role="alert" className="text-clay">{error}</p>}
      </div>
    </div>
  );
}
