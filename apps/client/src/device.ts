/** PC uniquement : on refuse les appareils tactiles sans pointeur fin, ou les écrans étroits. */
export function isUnsupportedDevice(): boolean {
  const coarseOnly = matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return coarseOnly || mobileUa || Math.min(screen.width, screen.height) < 600;
}
