/**
 * Evergreen homeowner guides published under /news (server-rendered by the
 * `news` Firebase function). Curated here so city pages and other React pages
 * can link to them for internal linking + a genuine next step for readers.
 *
 * Titles and descriptions mirror the published articles exactly — nothing is
 * invented. When a new evergreen homeowner guide publishes, add it here; the
 * two B2B articles (painter marketing) are intentionally excluded because the
 * audience of these pages is homeowners.
 *
 * Links are plain paths: /news/* is served by a Cloud Function, NOT a React
 * route, so consumers must render them as <a href> (full navigation), never the
 * client-side <Link>.
 */
export interface Guide {
  slug: string;
  title: string;
  blurb: string;
}

export const HOMEOWNER_GUIDES: Guide[] = [
  {
    slug: 'the-complete-guide-to-hiring-a-painter-in-sacramento',
    title: 'The Complete Guide to Hiring a Painter in Sacramento',
    blurb: 'A Sacramento homeowner’s guide to hiring a painter — cost expectations, timelines, permit rules, and red flags.',
  },
  {
    slug: '10-questions-to-ask-a-painter-before-you-hire-them',
    title: '10 Questions to Ask a Painter Before You Hire Them',
    blurb: 'The questions about licensing, prep, quotes, and warranties that reveal the right contractor before you sign.',
  },
  {
    slug: 'how-to-spot-a-bad-painting-contractor-7-red-flags',
    title: 'How to Spot a Bad Painting Contractor: 7 Red Flags',
    blurb: 'Seven warning signs — from vague quotes to missing licenses — so you can spot trouble before you commit.',
  },
  {
    slug: 'how-to-read-a-painting-estimate-what-should-be-included',
    title: 'How to Read a Painting Estimate: What Should Be Included',
    blurb: 'What a good quote includes — scope, prep, coats, and payment terms — and how to compare bids fairly.',
  },
  {
    slug: 'how-to-prepare-your-home-before-the-painters-arrive',
    title: 'How to Prepare Your Home Before the Painters Arrive',
    blurb: 'A checklist to prep your home inside and out, from moving furniture to pets, parking, and sprinklers.',
  },
  {
    slug: 'diy-vs-hiring-a-painter-which-makes-sense-for-your-home',
    title: 'DIY vs. Hiring a Painter: Which Makes Sense for Your Home?',
    blurb: 'Compare cost, time, safety, and results to decide whether to paint it yourself or bring in a pro.',
  },
];
