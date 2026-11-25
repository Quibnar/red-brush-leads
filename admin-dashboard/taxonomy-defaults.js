// Default SEO taxonomy — bundled so the Taxonomy panel can seed Firestore
// in one click using the admin's own login (no service-account key needed).
// Source of truth mirrors scripts/seo-seed/{cities,services}.json.
export const DEFAULT_CITIES = [
  {
    "slug": "sacramento",
    "name": "Sacramento",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "elk-grove",
    "name": "Elk Grove",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "roseville",
    "name": "Roseville",
    "county": "Placer County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "folsom",
    "name": "Folsom",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "citrus-heights",
    "name": "Citrus Heights",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "rancho-cordova",
    "name": "Rancho Cordova",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "rocklin",
    "name": "Rocklin",
    "county": "Placer County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "lincoln",
    "name": "Lincoln",
    "county": "Placer County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "el-dorado-hills",
    "name": "El Dorado Hills",
    "county": "El Dorado County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "granite-bay",
    "name": "Granite Bay",
    "county": "Placer County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "fair-oaks",
    "name": "Fair Oaks",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "carmichael",
    "name": "Carmichael",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "orangevale",
    "name": "Orangevale",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "antelope",
    "name": "Antelope",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "north-highlands",
    "name": "North Highlands",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "rio-linda",
    "name": "Rio Linda",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "loomis",
    "name": "Loomis",
    "county": "Placer County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "auburn",
    "name": "Auburn",
    "county": "Placer County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "cameron-park",
    "name": "Cameron Park",
    "county": "El Dorado County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "shingle-springs",
    "name": "Shingle Springs",
    "county": "El Dorado County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "placerville",
    "name": "Placerville",
    "county": "El Dorado County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "west-sacramento",
    "name": "West Sacramento",
    "county": "Yolo County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "davis",
    "name": "Davis",
    "county": "Yolo County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "woodland",
    "name": "Woodland",
    "county": "Yolo County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "galt",
    "name": "Galt",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "wilton",
    "name": "Wilton",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "rancho-murieta",
    "name": "Rancho Murieta",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "gold-river",
    "name": "Gold River",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "natomas",
    "name": "Natomas",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  },
  {
    "slug": "arden-arcade",
    "name": "Arden-Arcade",
    "county": "Sacramento County",
    "neighbors": [],
    "active": true
  }
];

export const DEFAULT_SERVICES = [
  {
    "slug": "interior-painting",
    "name": "Interior Painting",
    "shortName": "Interior",
    "leadProjectType": "interior",
    "faqSeed": [
      {
        "q": "How much does interior painting cost?",
        "a": "Interior Painting costs vary by project size, surface condition, and finish. Request free quotes to compare local pricing for your specific job."
      },
      {
        "q": "How do I find a trustworthy painter for interior painting?",
        "a": "Red Brush connects you with vetted, background-checked local painters and shows verified reviews from completed jobs, so you can compare and choose with confidence."
      }
    ],
    "active": true
  },
  {
    "slug": "exterior-painting",
    "name": "Exterior Painting",
    "shortName": "Exterior",
    "leadProjectType": "exterior",
    "faqSeed": [
      {
        "q": "How much does exterior painting cost?",
        "a": "Exterior Painting costs vary by project size, surface condition, and finish. Request free quotes to compare local pricing for your specific job."
      },
      {
        "q": "How do I find a trustworthy painter for exterior painting?",
        "a": "Red Brush connects you with vetted, background-checked local painters and shows verified reviews from completed jobs, so you can compare and choose with confidence."
      }
    ],
    "active": true
  },
  {
    "slug": "cabinet-painting-refinishing",
    "name": "Cabinet Painting & Refinishing",
    "shortName": "Cabinets",
    "leadProjectType": "cabinets",
    "faqSeed": [
      {
        "q": "How much does cabinet painting & refinishing cost?",
        "a": "Cabinet Painting & Refinishing costs vary by project size, surface condition, and finish. Request free quotes to compare local pricing for your specific job."
      },
      {
        "q": "How do I find a trustworthy painter for cabinet painting & refinishing?",
        "a": "Red Brush connects you with vetted, background-checked local painters and shows verified reviews from completed jobs, so you can compare and choose with confidence."
      }
    ],
    "active": true
  },
  {
    "slug": "deck-fence-staining",
    "name": "Deck & Fence Staining",
    "shortName": "Deck & Fence",
    "leadProjectType": "deck-fence",
    "faqSeed": [
      {
        "q": "How much does deck & fence staining cost?",
        "a": "Deck & Fence Staining costs vary by project size, surface condition, and finish. Request free quotes to compare local pricing for your specific job."
      },
      {
        "q": "How do I find a trustworthy painter for deck & fence staining?",
        "a": "Red Brush connects you with vetted, background-checked local painters and shows verified reviews from completed jobs, so you can compare and choose with confidence."
      }
    ],
    "active": true
  },
  {
    "slug": "commercial-painting",
    "name": "Commercial Painting",
    "shortName": "Commercial",
    "leadProjectType": "commercial",
    "faqSeed": [
      {
        "q": "How much does commercial painting cost?",
        "a": "Commercial Painting costs vary by project size, surface condition, and finish. Request free quotes to compare local pricing for your specific job."
      },
      {
        "q": "How do I find a trustworthy painter for commercial painting?",
        "a": "Red Brush connects you with vetted, background-checked local painters and shows verified reviews from completed jobs, so you can compare and choose with confidence."
      }
    ],
    "active": true
  },
  {
    "slug": "drywall-repair-painting",
    "name": "Drywall Repair & Painting",
    "shortName": "Drywall",
    "leadProjectType": "other",
    "faqSeed": [
      {
        "q": "How much does drywall repair & painting cost?",
        "a": "Drywall Repair & Painting costs vary by project size, surface condition, and finish. Request free quotes to compare local pricing for your specific job."
      },
      {
        "q": "How do I find a trustworthy painter for drywall repair & painting?",
        "a": "Red Brush connects you with vetted, background-checked local painters and shows verified reviews from completed jobs, so you can compare and choose with confidence."
      }
    ],
    "active": true
  },
  {
    "slug": "popcorn-ceiling-removal",
    "name": "Popcorn Ceiling Removal",
    "shortName": "Popcorn Ceiling",
    "leadProjectType": "other",
    "faqSeed": [
      {
        "q": "How much does popcorn ceiling removal cost?",
        "a": "Popcorn Ceiling Removal costs vary by project size, surface condition, and finish. Request free quotes to compare local pricing for your specific job."
      },
      {
        "q": "How do I find a trustworthy painter for popcorn ceiling removal?",
        "a": "Red Brush connects you with vetted, background-checked local painters and shows verified reviews from completed jobs, so you can compare and choose with confidence."
      }
    ],
    "active": true
  },
  {
    "slug": "stucco-painting",
    "name": "Stucco Painting",
    "shortName": "Stucco",
    "leadProjectType": "exterior",
    "faqSeed": [
      {
        "q": "How much does stucco painting cost?",
        "a": "Stucco Painting costs vary by project size, surface condition, and finish. Request free quotes to compare local pricing for your specific job."
      },
      {
        "q": "How do I find a trustworthy painter for stucco painting?",
        "a": "Red Brush connects you with vetted, background-checked local painters and shows verified reviews from completed jobs, so you can compare and choose with confidence."
      }
    ],
    "active": true
  },
  {
    "slug": "wallpaper-removal",
    "name": "Wallpaper Removal",
    "shortName": "Wallpaper Removal",
    "leadProjectType": "other",
    "faqSeed": [
      {
        "q": "How much does wallpaper removal cost?",
        "a": "Wallpaper Removal costs vary by project size, surface condition, and finish. Request free quotes to compare local pricing for your specific job."
      },
      {
        "q": "How do I find a trustworthy painter for wallpaper removal?",
        "a": "Red Brush connects you with vetted, background-checked local painters and shows verified reviews from completed jobs, so you can compare and choose with confidence."
      }
    ],
    "active": true
  },
  {
    "slug": "pressure-washing",
    "name": "Pressure Washing",
    "shortName": "Pressure Washing",
    "leadProjectType": "other",
    "faqSeed": [
      {
        "q": "How much does pressure washing cost?",
        "a": "Pressure Washing costs vary by project size, surface condition, and finish. Request free quotes to compare local pricing for your specific job."
      },
      {
        "q": "How do I find a trustworthy painter for pressure washing?",
        "a": "Red Brush connects you with vetted, background-checked local painters and shows verified reviews from completed jobs, so you can compare and choose with confidence."
      }
    ],
    "active": true
  }
];
