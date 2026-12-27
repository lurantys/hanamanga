import Image from "next/image";
import { FooterNav, FooterText } from "./FooterText";

export function Footer() {
  return (
    <footer className="mt-auto border-t border-white/5 bg-zinc-950">
      <div className="mx-auto max-w-7xl px-5 py-6 md:px-10">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
          <div className="flex items-center gap-2">
            <Image
              src="/logo-v2.png"
              alt="Hana"
              width={28}
              height={28}
              className="h-7 w-7 rounded-lg object-contain"
            />
            <span className="font-bold text-zinc-50">Hana</span>
          </div>
          <FooterText />
          <FooterNav />
        </div>
        <p className="mt-4 border-t border-white/5 pt-3 text-xs text-zinc-700">
          © {new Date().getFullYear()} Hana. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
