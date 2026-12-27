import { Suspense } from "react";
import { AuthButton } from "@/components/AuthButton";
import { BackToTop } from "@/components/BackToTop";
import { Footer } from "@/components/Footer";
import { HeaderNav } from "@/components/HeaderNav";
import { MobileTabBar } from "@/components/MobileTabBar";
import { SearchBar } from "@/components/SearchBar";
import { MobileSectionToggle, ResumeSection, SectionToggle } from "@/components/SectionToggle";

function Header() {
  return (
    <header className="fixed inset-x-0 top-[calc(1.5rem+env(safe-area-inset-top))] z-40 hidden justify-center px-4 lg:flex">
      <div className="flex w-fit max-w-[calc(100vw-1rem)] items-center justify-center gap-3 rounded-full border border-zinc-700/50 bg-zinc-950/70 px-3 py-3 shadow-[0_8px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] ring-1 ring-inset ring-white/10 backdrop-blur-xl md:gap-6 md:px-4">
        <HeaderNav />
        <div className="flex items-center gap-3">
          <SectionToggle />
          <Suspense fallback={null}>
            <SearchBar />
          </Suspense>
          <AuthButton />
        </div>
      </div>
    </header>
  );
}

export default function MainLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <Header />
      <MobileSectionToggle />
      <ResumeSection />
      {children}
      <Footer />
      <BackToTop />
      <MobileTabBar />
      <div
        aria-hidden
        className="h-[calc(6rem+env(safe-area-inset-bottom))] lg:hidden"
      />
    </>
  );
}
