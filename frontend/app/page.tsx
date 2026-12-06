import type { Metadata } from 'next'

import { Navbar } from '@/components/navbar'
import { Footer } from '@/components/footer'
import { HeroSection } from '@/components/landing/hero-section'
import { CapabilitiesSection } from '@/components/landing/capabilities-section'
import { AudienceSection } from '@/components/landing/audience-section'
import { FaqSection } from '@/components/landing/faq-section'
import { CTASection } from '@/components/landing/cta-section'
import { BackToTop } from '@/components/landing/back-to-top'

// Only the homepage declares a canonical; a root-layout canonical would be inherited by every page.
export const metadata: Metadata = {
  alternates: { canonical: '/' },
}

export default function HomePage() {
  return (
    <div className="relative min-h-screen bg-background">
      <Navbar />
      <main id="main-content">
        <HeroSection />
        <CapabilitiesSection />
        <AudienceSection />
        <FaqSection />
        <CTASection />
      </main>
      <Footer />
      <BackToTop />
    </div>
  )
}
