import { notFound } from "next/navigation";
import { experimentalEnabled } from "@/lib/experimental";

export default function Layout({ children }: { children: React.ReactNode }) {
  if (!experimentalEnabled()) notFound(); // demo-only surface: not part of a customer deployment (src/lib/experimental.ts)
  return children;
}
