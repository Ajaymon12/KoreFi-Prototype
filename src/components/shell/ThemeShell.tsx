"use client";
import { cn } from "@/lib/utils";
import { useTheme } from "./useTheme";

export type Product = "owner" | "ops";

/** The app's outer frame: scopes the Foundation tokens to the resolved light/dark theme and,
 *  for the Ops product, swaps the accent (see app/ops-theme.css). `workspace`: the owner workspace, which has its own
 *  base text styles (app/(mvp3)/(workspace)/workspace.css). */
export function ThemeShell({ className, product = "owner", workspace, children }: { className?: string; product?: Product; workspace?: boolean; children: React.ReactNode }) {
  const { resolved } = useTheme();
  return (
    <div data-product={product} data-workspace={workspace || undefined} className={cn(resolved, className)} style={{ colorScheme: resolved }}>
      {children}
    </div>
  );
}
