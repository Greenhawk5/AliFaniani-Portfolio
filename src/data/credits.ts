export type CreditCategory = 'pet' | 'workstation' | 'original' | 'ui'

export interface AssetCredit {
  id: string
  category: CreditCategory
  title: string
  assetPath: string
  creator: string
  license: string
  licenseUrl: string | null
  sourceUrl: string | null
  attributionText: string
  modifications?: string
  note?: string
}

export const WORKSPACE_CREDITS: readonly AssetCredit[] = [
  {
    id: 'cat',
    category: 'pet',
    title: 'An Animated Cat (Lumi)',
    assetPath: '/models/pet/cat.glb',
    creator: 'Evil_Katz',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/6YPwH',
    attributionText:
      '"An Animated Cat" (https://skfb.ly/6YPwH) by Evil_Katz is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
    modifications:
      'Refined fur texture into pearl-white coat with emerald-green eyes, added compatible idle/walk/sleep/eat clips alongside preserved Take 001, and optimized for web.',
  },
  {
    id: 'cat-bed',
    category: 'pet',
    title: 'Basic Cat Bed',
    assetPath: '/models/pet/cat_bed.glb',
    creator: 'dojarico',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/oLB6s',
    attributionText:
      '"Basic Cat Bed" (https://skfb.ly/oLB6s) by dojarico is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
    modifications:
      'Redesigned PBR fabric materials in dark charcoal, slate-navy, and muted sage; grounded to origin and simplified geometry for web.',
  },
  {
    id: 'pet-props',
    category: 'pet',
    title: 'Pet Props (Food & Water Bowls)',
    assetPath: '/models/pet/food_bowl.glb, /models/pet/water_bowl.glb',
    creator: 'heathermichno',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/o7nGT',
    attributionText:
      '"Pet Props" (https://skfb.ly/o7nGT) by heathermichno is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
    modifications:
      'Isolated the twin food bowl and water dispenser meshes and compressed embedded textures to 512px WebP.',
  },
  {
    id: 'chair',
    category: 'workstation',
    title: 'Corsair T3 Rush Gaming Chair',
    assetPath: '/models/workstation/chair.glb',
    creator: 'BlackCube',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/psoYQ',
    attributionText:
      '"Corsair T3 Rush Gaming Chair" (https://skfb.ly/psoYQ) by BlackCube is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
  },
  {
    id: 'headset',
    category: 'workstation',
    title: 'Razer Headset',
    assetPath: '/models/workstation/headset.glb',
    creator: 'harithsami01',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/orzOD',
    attributionText:
      '"Razer Headset" (https://skfb.ly/orzOD) by harithsami01 is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
  },
  {
    id: 'jet-the-hawk',
    category: 'workstation',
    title: 'Sonic Generations - Jet the Hawk Statue',
    assetPath: '/models/workstation/jet_the_hawk.glb',
    creator: 'blacktailsthefox',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/6zqNv',
    attributionText:
      '"Sonic Generations - Jet the Hawk Statue" (https://skfb.ly/6zqNv) by blacktailsthefox is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
  },
  {
    id: 'keyboard',
    category: 'workstation',
    title: 'RAZER HUNTSMAN',
    assetPath: '/models/workstation/keyboard.glb',
    creator: 'snrnsrk5',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/osKFY',
    attributionText:
      '"RAZER HUNTSMAN" (https://skfb.ly/osKFY) by snrnsrk5 is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
  },
  {
    id: 'mic',
    category: 'workstation',
    title: 'Razer Mic (Game ready)',
    assetPath: '/models/workstation/mic.glb',
    creator: 'VAhmad99',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/o877t',
    attributionText:
      '"Razer Mic (Game ready)" (https://skfb.ly/o877t) by VAhmad99 is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
  },
  {
    id: 'mouse',
    category: 'workstation',
    title: 'Mouse - Razer DeathAdder',
    assetPath: '/models/workstation/mouse.glb',
    creator: 'gimora',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    sourceUrl: 'https://skfb.ly/o8Bzo',
    attributionText:
      '"Mouse - Razer DeathAdder" (https://skfb.ly/o8Bzo) by gimora is licensed under CC Attribution-NonCommercial-ShareAlike (http://creativecommons.org/licenses/by-nc-sa/4.0/).',
    note: 'NonCommercial & ShareAlike terms apply.',
  },
  {
    id: 'pc',
    category: 'workstation',
    title: 'Custom Gaming PC',
    assetPath: '/models/workstation/pc.glb',
    creator: 'Yolala3D | Y3D',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/otsTr',
    attributionText:
      '"Custom Gaming PC" (https://skfb.ly/otsTr) by Yolala3D | Y3D is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
  },
  {
    id: 'speaker',
    category: 'workstation',
    title: 'Razer Nommo speakers',
    assetPath: '/models/workstation/speaker.glb',
    creator: 'Fred Drabble',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/6zZDO',
    attributionText:
      '"Razer Nommo speakers" (https://skfb.ly/6zZDO) by Fred Drabble is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
  },
  {
    id: 'stand',
    category: 'workstation',
    title: 'Razer Base Station Chroma Headset Stand',
    assetPath: '/models/workstation/stand.glb',
    creator: 'Rasyinggan 3D',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    sourceUrl: 'https://skfb.ly/oo7BF',
    attributionText:
      '"Razer Base Station Chroma Headset Stand" (https://skfb.ly/oo7BF) by Rasyinggan 3D is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).',
  },
  {
    id: 't-figure',
    category: 'original',
    title: 'T Figure Collectible',
    assetPath: '/models/t-figure.glb',
    creator: 'Ali Faniani',
    license: 'Proprietary (All Rights Reserved)',
    licenseUrl: null,
    sourceUrl: null,
    attributionText: 'Original 3D figurine created by Ali Faniani.',
  },
  {
    id: 'circleloaders',
    category: 'ui',
    title: 'Circleloaders Animated SVG Visuals',
    assetPath: 'LoadingVeil.tsx, GooExperienceIcon.tsx',
    creator: 'Domi Kissi',
    license: 'Creator Attribution',
    licenseUrl: null,
    sourceUrl: 'https://circleloaders.dominikakissi.com/#top',
    attributionText:
      'Animated circular SVG loader visuals adapted from Circleloaders (https://circleloaders.dominikakissi.com/#top) by Domi Kissi (https://dominikakissi.com).',
  },
]

export const CAT_BED_CREDIT = WORKSPACE_CREDITS.find((c) => c.id === 'cat-bed')!
export const CAT_MODEL_CREDIT = WORKSPACE_CREDITS.find((c) => c.id === 'cat')!
export const PET_PROPS_CREDIT = WORKSPACE_CREDITS.find((c) => c.id === 'pet-props')!

