import { Anton, Manrope } from "next/font/google";
import Image from "next/image";
import css from "./brand.module.css";

/* What the front page and the sign-in pages share with the IzipCore website. */
const display = Anton({ weight: "400", subsets: ["latin"], variable: "--font-display" });
const sans = Manrope({ subsets: ["latin"], variable: "--font-landing" });

export const brandFonts = `${display.variable} ${sans.variable}`;
export const blueprint = css.blueprint;

/** IzipCore's mark: an open ring around an "i" with a teal dot. */
export function BrandMark() {
  return (
    <svg viewBox="0 0 96 96" width="34" height="34" aria-hidden="true">
      <path
        d="M70.6 23.7 A33 33 0 1 0 70.6 72.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <circle cx="48" cy="35.5" r="5.6" fill="#2dd4bf" />
      <rect x="44" y="45" width="8" height="21.5" rx="4" fill="currentColor" />
    </svg>
  );
}

/** Izi is decoration here: the text beside the picture always says what matters. */
export function Izi({
  pose,
  width,
  height,
  className,
}: {
  pose: string;
  width: number;
  height: number;
  className: string | undefined;
}) {
  return <Image src={`/izi/izi-${pose}.webp`} width={width} height={height} alt="" unoptimized className={className} />;
}
