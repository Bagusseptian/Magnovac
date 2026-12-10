interface Props {
  level: number;
  size?: number;
}

/**
 * Ikon bentuk geometris unik per level agar status tidak bergantung pada warna saja:
 * - Level I (Normal): Lingkaran
 * - Level II (Waspada): Segitiga
 * - Level III (Siaga): Belah ketupat
 * - Level IV (Awas): Oktagon tanda berhenti
 */
export function LevelShapeIcon({ level, size = 32 }: Props) {
  const label =
    level === 1
      ? "Ikon Level I Normal"
      : level === 2
        ? "Ikon Level II Waspada"
        : level === 3
          ? "Ikon Level III Siaga"
          : "Ikon Level IV Awas";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-label={label}
      role="img"
      style={{ flexShrink: 0 }}
    >
      {level === 1 && (
        <circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="3" />
      )}
      {level === 2 && (
        <polygon points="16,4 29,27 3,27" fill="none" stroke="currentColor" strokeWidth="3" />
      )}
      {level === 3 && (
        <polygon points="16,3 29,16 16,29 3,16" fill="none" stroke="currentColor" strokeWidth="3" />
      )}
      {level >= 4 && (
        <polygon
          points="10,3 22,3 29,10 29,22 22,29 10,29 3,22 3,10"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
        />
      )}
      <text
        x="16"
        y="20"
        textAnchor="middle"
        fill="currentColor"
        fontSize="11"
        fontWeight="700"
        fontFamily="Archivo, sans-serif"
      >
        {level === 1 ? "I" : level === 2 ? "II" : level === 3 ? "III" : "IV"}
      </text>
    </svg>
  );
}
