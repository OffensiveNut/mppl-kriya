import { TopNav } from "@/components/landing/top-nav";
import { HeroSection } from "@/components/landing/hero-section";
import { FooterSection } from "@/components/landing/footer-section";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <TopNav />
      <main id="main-content" className="flex-1">
        <HeroSection />
      </main>
      <FooterSection />
    </div>
  );
}
