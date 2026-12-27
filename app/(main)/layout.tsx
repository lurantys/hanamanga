import { BackToTop } from "@/components/BackToTop";
import { Footer } from "@/components/Footer";
import { MobileTabBar } from "@/components/MobileTabBar";
import { MobileSectionToggle, ResumeSection } from "@/components/SectionToggle";
import { SiteHeader } from "@/components/SiteHeader";

export default function MainLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SiteHeader />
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
