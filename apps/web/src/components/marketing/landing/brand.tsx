/** The CorraTrade mark: a lime tile with a lowercase c. */
export function CorraMark({ size = 28 }: { size?: number }) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[9px] bg-[var(--lime)] font-semibold text-[#0b0d07] shadow-[0_0_24px_-6px_var(--lime)]"
      style={{ width: size, height: size, fontSize: size * 0.62, lineHeight: 1 }}
      aria-hidden="true"
    >
      c
    </span>
  );
}
