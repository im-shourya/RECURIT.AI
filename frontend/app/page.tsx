import type { Metadata } from 'next'

import { Navbar } from '@/components/navbar'
import { Footer } from '@/components/footer'
import { HeroSection } from '@/components/landing/hero-section'
import { PipelineScrubSection } from '@/components/landing/pipeline-scrub-section'
import { TrustValueSection } from '@/components/landing/trust-value-section'
import { ProductStorySection } from '@/components/landing/product-story-section'
import { CapabilitiesSection } from '@/components/landing/capabilities-section'
import { OrganizationWorkflowSection } from '@/components/landing/organization-workflow-section'
import { ApplicantWorkflowSection } from '@/components/landing/applicant-workflow-section'
import { DecisionMomentSection } from '@/components/landing/decision-moment-section'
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
        <PipelineScrubSection />
        <TrustValueSection />
        <ProductStorySection />
        <CapabilitiesSection />
        <OrganizationWorkflowSection />
        <ApplicantWorkflowSection />
        <DecisionMomentSection />
        <CTASection />
      </main>
      <Footer />
      <BackToTop />
    </div>
  )
}
