/**
 * The product catalog as the client's documents define it, used to fill an empty catalog.
 *
 * Sources (nothing here is AI-written):
 *   [SKU]  Phase 1 Evidence & Claims Control System → "Portfolio SKU Map": SKU / code, product
 *          name, type, current role, price (USD), commercial positioning, primary source
 *   [ACC]  same workbook, Arcane Herb sheet: ACC-01 tumbler (price 28, accessory only)
 *   [AGC]  same workbook, "AirGuard Product Comparison" + 2021 spec sheets (dimensions, best fit)
 *   [KHC]  same workbook, "King Product Comparison": SimpleStill explicit features and its
 *          published technical specifications; primary positioning per edition; open questions
 *   [W]    airguardhealth.com model pages / FAQ, as already used on the marketing site
 *          (frontend-2/src/data/airguard-models.ts, which tags every line with its source)
 *
 * Left out on purpose (Phase 1 claims control): untested efficacy wording, the King Hydrogen
 * "molecular structuring" / "programming" / "cellular" claims (marked TBD / not verified), and
 * AirGuard warranty, hose range and LT lifecycle (open questions) — those are in `notes`.
 *
 * Images are files in frontend-2/public/images/site (the photos the marketing site uses).
 */

const cleaning =
  'All AirGuard™ units can be cleaned with a disinfectant such as Cavi-Wipes. Soft lint-free cotton or microfiber cloth recommended.'; // [W] FAQ
const colours = 'Warm White (2700K), Cool White (6500K), Amber (2200K), Blue (470nm)'; // [W]
const airguardNotes =
  'Price not published (Phase 1 workbook). Open questions, keep off the website until confirmed: warranty; hose/cuff range.';

const airguard = [
  {
    sku: 'XP',
    slug: 'airguard-xp',
    name: 'AirGuard XP',
    productType: 'dental-technology',
    role: 'Flagship model', // [SKU]
    positioning: 'Visualization + magnification + HD camera + lighting + aerosol-management platform+ Computer', // [SKU]
    summary: 'AirGuard™ XP is the most technologically advanced aerosol guard.', // [W]
    bestFor: 'Tech-forward practices, DSOs, dental schools, visualization/documentation workflows', // [AGC]
    features: [
      'Integrated HD camera', // A-002
      'Integrated magnification for enhanced visualization', // A-003
      'Integrated adjustable procedure lighting', // A-004
      'Integrated high-definition screen',
      'Extra-oral suction',
      'Files can be downloaded to a USB thumb drive',
    ],
    specs: [
      ['Dimensions', '26.66 × 15.87 × 7 in'],
      ['Positioning', 'Designed to sit 12” above the patient'],
      ['Lighting', `LED side strips + four corner spotlights. ${colours}. Dimmable.`],
      ['Camera', '13.0 MP color camera · autofocus (VCM driven) · Full HD (1080p) 60 fps'],
      ['Interface', '10.1” LED display · Quad HD 2560 x 1600 IPS · capacitive USB touch screen'],
      ['Image transfer', 'USB thumb drive'],
      ['Adjustable', 'Stay in a neutral working position'],
      ['Cleaning', cleaning],
      ["What's included", 'One AirGuard™ XP unit with integrated camera, lighting, and attachment cuff'],
    ],
    price: null,
    sourceUrl: 'https://www.airguardhealth.com/technology',
    notes: airguardNotes,
    featured: true,
    images: ['airguard/product-xp-screen.webp', 'airguard/product-xp.webp'],
  },
  {
    sku: 'MP',
    slug: 'airguard-mp',
    name: 'AirGuard MP',
    productType: 'dental-technology',
    role: 'Integrated model',
    positioning: 'Aerosol guard + integrated lighting + extra-oral suction configuration',
    summary:
      'The portable AirGuard™ MP is equipped with an adjustable guard, extra-oral suction and integrated lighting.',
    bestFor: 'Practice wanting integrated suction + lighting without camera/magnification',
    features: [
      'LED side strips + four corner spotlights',
      'Warm white, cool white, amber and blue',
      'All the LED lights are dimmable',
      'Easy-to-clean polycarbonate guard',
      'Extra-oral suction',
    ],
    specs: [
      ['Dimensions', '26.66 × 15.87 × 7 in'],
      ['Positioning', 'Sits approximately 12” above the patient'],
      ['Lighting', `LED side strips + four corner spotlights. ${colours}. Dimmable.`],
      ['Guard', 'Easy-to-clean polycarbonate guard'],
      ['Ergonomic', 'Height adjusts and easily rotates when attached to a suction unit'],
      ['Cleaning', cleaning],
      ["What's included", 'One AirGuard™ MP guard with integrated lighting and attachment cuff'],
    ],
    price: null,
    sourceUrl: 'https://www.airguardhealth.com/technology',
    notes: airguardNotes,
    images: ['airguard/product-mp.webp'],
  },
  {
    sku: 'LT',
    slug: 'airguard-lt',
    name: 'AirGuard LT',
    productType: 'dental-technology',
    role: 'Shield / existing-suction model',
    positioning: 'Lightweight reusable aerosol guard designed to pair with existing suction/vacuum hose',
    summary:
      'AirGuard™ LT is our reusable, recyclable shield for those who already use an extra-oral suction unit.',
    bestFor: 'Practice already owning extra-oral suction and needing a broad guard',
    features: [
      'Easily slides onto most oral suction support systems',
      'Made from recyclable PETG plastic',
      'Reusable',
      'Up to 12” of space between the patient and provider',
    ],
    specs: [
      ['Dimensions', '24.4 × 13.5 × 7.25 in'],
      [
        'Mounting',
        'Easily slides onto most oral suction support systems. A zip tie connects around the vacuum for added support and stability.',
      ],
      ['Positioning', 'Up to 12” of space between the patient and provider'],
      ['Material', 'Made from recyclable PETG plastic · reusable'],
      ['Ergonomic', 'Height and rotation are adjustable when attached to suction unit'],
      ['Cleaning', cleaning],
      ["What's included", 'One AirGuard™ LT Shield · One White Zip Tie'],
    ],
    price: null,
    sourceUrl: 'https://www.airguardhealth.com/technology',
    notes: `${airguardNotes} The website's "disposable after 6 months" is not confirmed.`,
    images: ['airguard/product-lt-hero.webp', 'airguard/product-lt.webp'],
  },
  {
    sku: 'CH',
    slug: 'airguard-ch',
    name: 'AirGuard CH',
    productType: 'dental-technology',
    role: 'Chair/furniture-mount model',
    positioning: 'Clinical aerosol shield with flexible furniture/chair mounting',
    summary: 'The AirGuard™ CH is designed to be used in all kinds of clinical environments and spaces.',
    bestFor: 'Practice wanting a simple chair/furniture-mounted physical barrier',
    features: [
      'Freedom of mounting to any furniture',
      'Flexible arm allows desired positioning',
      'Scratch-resistant high-impact plastic shield',
      'Reusable',
    ],
    specs: [
      ['Arm', '36” flexible arm'],
      ['Clamp', 'Attaches to a surface of thicknesses varying from 1/4 in to 1 1/4 in'],
      ['Shield', 'Scratch-resistant high-impact plastic'],
      ['Care', 'Low-maintenance and portable. Easy to install, clean, and reusable.'],
      ['Cleaning', cleaning],
      ["What's included", 'CH shield, flexible arm/clamp, two fixtures (inner and outer)'],
    ],
    price: null,
    sourceUrl: 'https://www.airguardhealth.com/technology',
    notes: airguardNotes,
    images: ['airguard/product-ch.webp'],
  },
];

const kingOpen =
  'Not yet confirmed for this edition (King product-gap questions): output rate, capacity, dimensions, weight, voltage, wattage; which editions include programmable light, sound, frequencies, glass collection and remineralization. Website claims about molecular structuring, hydrogen programming and cellular function are not verified: keep them off product copy.';

const king = [
  {
    sku: 'Simple Still',
    slug: 'king-hydrogen-simplestill',
    name: 'King Hydrogen SimpleStill',
    productType: 'water-distillation',
    role: 'Entry model',
    positioning: 'Point-of-use steam distillation; simple countertop operation',
    summary: 'Practical / dental countertop distiller', // [KHC] primary positioning
    features: [
      'Steam / water distillation',
      'No installation / plug-in',
      'Made in USA',
      'High-grade stainless steel',
      'Boil-dry / lower-scale design',
      'Timer shut-off / overheat protection',
    ],
    specs: [
      ['Item #', '46998DP'],
      ['Width', '13.75" (35 cm)'],
      ['Depth', '9.875" (25 cm)'],
      ['Height (120V)', '15.75" (40 cm)'],
      ['Height (240V)', '16.5" (42 cm)'],
      ['Machine weight', '26 lb (12 kg)'],
      ['Shipping weight', '32 lb (14.5 kg)'],
      ['Current draw 120V', '6.9 A'],
      ['Current draw 240V', '3.5 A'],
      ['Total wattage', '800 W'],
      ['Output rate', '3 L in approx. 3 hours'],
      ['Warranty', '5-year limited; 2 years electrical'],
    ],
    price: 1100,
    sourceUrl: 'https://www.airguardhealth.com/orringtonpublishing/p/king-hydrogen-simplestill',
    images: ['king-hydrogen/simplestill.webp'],
  },
  {
    sku: 'Founder Edition',
    slug: 'king-hydrogen-founder-edition',
    name: 'King Hydrogen Founder Edition',
    productType: 'premium-water',
    role: 'Premium edition',
    positioning: 'Premium King Hydrogen experience with light/sound positioning, Magnetic Induction used for heating water',
    summary: 'Premium King Hydrogen wellness edition',
    features: ['Sold as King Hydrogen Water Distillery'],
    price: 3000,
    sourceUrl: 'https://www.airguardhealth.com/orringtonpublishing/p/king-hydrogen-founder-edition',
    notes: kingOpen,
    images: ['king-hydrogen/founder.webp'],
  },
  {
    sku: 'Aurora Edition',
    slug: 'king-hydrogen-aurora-edition',
    name: 'King Hydrogen Aurora Edition',
    productType: 'premium-water',
    role: 'Visual/light-led premium edition',
    positioning: 'Premium water experience with strong light-led branding, Magnetic Induction used for heating water',
    summary: 'Premium light-led / transformation edition',
    features: ['Sold as King Hydrogen Water Distillery'],
    price: 3800,
    sourceUrl: 'https://www.airguardhealth.com/orringtonpublishing/p/king-hydrogen-aurora-edition',
    notes: kingOpen,
    images: ['king-hydrogen/aurora.webp', 'king-hydrogen/aurora-cabinet-crest.webp'],
  },
  {
    sku: 'The Monarch',
    slug: 'king-hydrogen-the-monarch',
    name: 'King Hydrogen The Monarch',
    productType: 'premium-water',
    role: 'Flagship luxury edition',
    positioning:
      'Luxury flagship positioning around design, transformation and premium experience, Magnetic Induction used for heating water',
    summary: 'Luxury / flagship edition',
    features: ['Sold as King Hydrogen Water Distillery'],
    price: 4000,
    sourceUrl: 'https://www.airguardhealth.com/orringtonpublishing/p/king-hydrogen-the-monarch',
    notes: kingOpen,
    images: ['king-hydrogen/monarch.webp'],
  },
  {
    sku: 'King Guard',
    slug: 'king-guard',
    name: 'King Guard',
    productType: 'premium-water',
    role: 'Closed-door variation',
    positioning:
      'King Hydrogen variation with a full door panel that completely conceals the glass jar, Magnetic Induction used for heating water',
    summary: 'Closed-door premium variation',
    features: ['Closed door conceals glass jar'],
    price: null,
    sourceUrl: null, // project-confirmed (31 Aug meeting); not on the website yet
    notes:
      'Project-confirmed closed-door variation, not yet on the website. No product photo yet (the site shows a labelled demo render). Open: price, warranty and which base platform it inherits.',
    draft: true,
    images: [],
  },
];

/** [SKU] Arcane Herb rows in code order: [code, name without "Herbal Tea", price]. */
const teas = [
  ['T01', 'Kidney Cleanse', 26.95],
  ['T02', 'Lung Detox', 32.95],
  ['T03', 'Jujube Sleep Peace', 32.95],
  ['T05', 'Liver Detox', 26.95],
  ['T06', 'Blood Pressure Balance', 26.95],
  ['T07', 'Nasal Ease', 26.95],
  ['T08', 'Eye Clear', 26.95],
  ['T09', 'Sugar Balance', 26.95],
  ['T10', 'Vocal Clear', 26.95],
  ['T11', 'Honeysuckle & Forsythia Cold', 26.95],
  ['T12', 'Slim Ease', 26.95],
  ['T13', 'Blood & Qi Tonic', 26.95],
  ['T15', 'Uric Balance', 26.95],
  ['T16', 'Joint Ease', 26.95],
  ['T17', 'Liver & Kidney Tonic', 26.95],
  ['T18', "Men's Tonic", 26.95],
  ['T19', 'Immune Defense', 26.95],
  ['T20', 'Adaptogen Tonic', 32.95],
  ['T21', 'Artery Flow', 32.95],
  ['T22', 'Relaxing', 26.95],
  ['T23', 'Pancreas Ease', 26.95],
  ['T25', 'Reishi Tonic', 32.95],
  ['T26', 'Detox', 26.95],
  ['T27', 'Brain Tonic', 32.95],
  ['T28', 'Vitality Tonic', 32.95],
  ['T29', 'Ginseng & Astragalus Tonic', 32.95],
  ['T30', 'Prostate Ease', 26.95],
  ['T31', 'Menopause Ease', 26.95],
  ['T32', 'Lipid Balance', 26.95],
  ['T33', 'Gut Balance', 26.95],
  ['T35', 'Stomach Tonic', 26.95],
  ['T36', 'Brain Clear', 26.95],
  ['T37', "Women's Tonic", 26.95],
  ['T38', 'Hemor Ease', 26.95],
  ['T39', 'Qi Tonic', 32.95],
  ['T50', 'Bupleurum', 32.95],
  ['T51', 'Move Ease', 26.95],
  ['T52', 'Jing Tonic', 26.95],
];
/** Shown in the lineup on the marketing site's home page. */
const FEATURED_TEAS = ['T03', 'T05', 'T19', 'T20', 'T22', 'T26', 'T27', 'T33'];

const fileSlug = (text) =>
  text
    .replace(/'/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

const arcane = [
  ...teas.map(([code, name, price]) => ({
    sku: code,
    slug: fileSlug(`${code} ${name}`),
    name: `${name} Herbal Tea`,
    productType: 'herbal-tea',
    role: 'Active catalog SKU',
    positioning: 'Plant-based herbal tea positioned by formula/health interest',
    price,
    sourceUrl: 'https://arcaneherb.com/collections/all',
    notes:
      'Product name/price are catalog facts; any health-effect implication requires qualified/regulatory treatment.',
    featured: FEATURED_TEAS.includes(code),
    images: [`arcane-herb/${fileSlug(`${code} ${name}`)}.webp`],
  })),
  {
    sku: 'ACC-01',
    slug: 'insulated-ceramic-tumbler-16-oz',
    name: 'Insulated Ceramic Tumbler, 16 oz',
    productType: 'accessory',
    role: 'Accessory',
    price: 28,
    sourceUrl: 'https://arcaneherb.com/collections/all',
    notes: 'Accessory only; excluded from the 38 infusion-SKU count.',
    images: ['arcane-herb/insulated-ceramic-tumbler-for-herbal-tea.webp'],
  },
];

module.exports = { airguard, 'king-hydrogen': king, 'arcane-herb': arcane };
