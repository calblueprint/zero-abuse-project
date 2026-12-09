import { DM_Sans, Onest, Raleway } from "next/font/google";

export const raleway = Raleway({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const dmSans = DM_Sans({
  subsets: ["latin"],
  axes: ["opsz"],
});

export const onest = Onest({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-atlas",
});
