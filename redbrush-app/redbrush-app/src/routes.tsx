import type { RouteObject } from 'react-router-dom';
import { useParams } from 'react-router-dom';
import { getCity } from './lib/cities';
import HomePage from './pages/index';
import HowItWorksPage from './pages/how-it-works';
import AboutPage from './pages/about';
import QuoteFunnelPage from './pages/contact';
import FAQPage from './pages/faq';
import CityPage from './pages/city';
import ThankYouPage from './pages/thank-you';
import PrivacyPolicyPage from './pages/legal/privacy-policy';
import TermsOfServicePage from './pages/legal/terms-of-service';
import ContractorTermsPage from './pages/legal/contractor-terms';
import LeadQualityStandardsPage from './pages/legal/lead-quality-standards';
import SmsAlertsPage from './pages/legal/sms-alerts';
import ProdNotFoundPage from './pages/_404';

const NotFoundPage = ProdNotFoundPage;

/**
 * Service-area pages. One template, driven by src/data/cities.json.
 * Unknown slugs fall through to the 404 page, so the dynamic segment can never
 * silently absorb a mistyped or retired URL.
 */
function CityRoute() {
  const { citySlug } = useParams<{ citySlug: string }>();
  const city = getCity(citySlug);
  if (!city) return <NotFoundPage />;
  return <CityPage slug={city.slug} />;
}

/**
 * Homeowner-only IA (requirement A-IA-01/02).
 * The two contractor legal pages remain reachable-but-unlinked pending
 * client confirmation (A-IA-03); they are excluded from nav and sitemap.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <HomePage /> },
  { path: '/how-it-works', element: <HowItWorksPage /> },
  { path: '/about', element: <AboutPage /> },
  { path: '/contact', element: <QuoteFunnelPage /> },
  { path: '/faq', element: <FAQPage /> },
  { path: '/thank-you', element: <ThankYouPage /> },
  { path: '/legal/privacy-policy', element: <PrivacyPolicyPage /> },
  { path: '/legal/terms-of-service', element: <TermsOfServicePage /> },
  { path: '/legal/contractor-terms', element: <ContractorTermsPage /> },
  { path: '/legal/lead-quality-standards', element: <LeadQualityStandardsPage /> },
  { path: '/legal/sms-alerts', element: <SmsAlertsPage /> },
  { path: '/:citySlug', element: <CityRoute /> },
  { path: '*', element: <NotFoundPage /> },
];

export type Path =
  | '/'
  | '/how-it-works'
  | '/about'
  | '/contact'
  | '/faq'
  | '/el-dorado-hills'
  | '/granite-bay'
  | '/elk-grove'
  | '/rancho-cordova'
  | '/thank-you'
  | '/legal/privacy-policy'
  | '/legal/terms-of-service'
  | '/legal/contractor-terms'
  | '/legal/lead-quality-standards'
  | '/legal/sms-alerts';
export type Params = Record<string, string | undefined>;
