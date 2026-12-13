import { flushSync } from "react-dom";

export type SlideDir = "forward" | "back";

type VTDocument = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } };

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Browser mendukung View Transitions dan pengguna tidak meminta gerak dikurangi. */
export const canSlide = (): boolean =>
  typeof document !== "undefined" && typeof (document as VTDocument).startViewTransition === "function" && !reducedMotion();

/**
 * Pindah tab/halaman sebagai geser horizontal: tampilan lama keluar, yang baru masuk dari arah tab tujuan.
 * Header, pita level, dan baris tab diberi view-transition-name di CSS sehingga diam di tempat.
 * Tanpa dukungan browser (mis. iOS < 18), perubahan langsung diterapkan dan animasi CSS lama yang berjalan.
 */
export function slideTo(update: () => void, dir: SlideDir): void {
  if (!canSlide()) {
    update();
    return;
  }
  document.documentElement.dataset.slideDir = dir;
  (document as VTDocument).startViewTransition!(() => flushSync(update));
}

export const dirByIndex = (order: readonly string[], from: string, to: string): SlideDir =>
  order.indexOf(to) < order.indexOf(from) ? "back" : "forward";
