import { asset } from "@/lib/asset";
import { cn } from "@/lib/utils";

/** Kori, the one AI the owner talks to: the KoreFi character on a pale circle. Agents keep their own faces elsewhere. */
export function KoriMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center overflow-hidden rounded-circle bg-(--brand-500)", className)} style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small local SVG, nothing to optimise */}
      <img src={asset("/agents/korefi.svg")} alt="" className="size-[92%] object-contain" />
    </span>
  );
}
