export const DESIGN_TOKENS = {
  colors: {
    canvas: "#FFFFFF",
    surface: "#FFFFFF",
    champagne: "#F6F4F0",
    sand: "#E8E3DC",
    obsidian: "#141210",
    obsidianSoft: "#221F1C",
    inkPrimary: "#141210",
    inkSecondary: "#504941",
    inkMuted: "#665E55",
    gold: "#7A561E",
    goldAccent: "#B68B46",
    goldLight: "#D8B77C",
    garnet: "#8E2334",
    emerald: "#1B5E3A",
    border: "#E6E2DC",
  },
  radii: {
    none: "0px",
    subtle: "4px",
    card: "12px",
    editorial: "20px",
    pill: "9999px",
  },
  durations: {
    fast: 0.18,
    normal: 0.32,
    editorial: 0.55,
  },
  easings: {
    editorial: [0.22, 1, 0.36, 1] as const,
    smooth: [0.4, 0, 0.2, 1] as const,
  },
  breakpoints: {
    sm: 640,
    md: 768,
    lg: 1024,
    xl: 1280,
    "2xl": 1536,
  },
} as const;

export const BRAND_INFO = {
  name: "The House Of Labels",
  monogram: "RB",
  designer: "Rimple Bhandari",
  tagline: "Style Talks, Fashion Walks",
  promoCode: "",
  promoDiscountPercent: 0,
  promoLabel: "COMPLIMENTARY SHOWROOM STYLING & WORLDWIDE DISPATCH INQUIRIES",
  phoneDisplay: "+91 97796 03101",
  phoneHref: "tel:+919779603101",
  whatsappHref: "https://wa.me/919779603101",
  email: "support@thehouseoflabels.shop",
  address: "1B, Hukam Singh Rd, Shivala Colony, Amritsar, Punjab 143001",
  hoursWeekday: "11:00 AM – 8:00 PM (Mon – Sat)",
  hoursSunday: "12:00 PM – 5:00 PM (Sunday)",
  mapsUrl: "https://maps.app.goo.gl/Lv3RCP1UXeFFXaJW9",
  googleBusinessUrl: "https://share.google/7Zy5pfatPjyjUau6c",
} as const;

export const SIZE_GUIDE_ROWS = [
  { size: "XS", chest: '34"', waist: '28"', hips: '34"', length: '44" – 54"' },
  { size: "S", chest: '36"', waist: '30"', hips: '36"', length: '44" – 54"' },
  { size: "M", chest: '38"', waist: '32"', hips: '38"', length: '45" – 55"' },
  { size: "L", chest: '40"', waist: '34"', hips: '40"', length: '45" – 55"' },
  { size: "XL", chest: '42"', waist: '36"', hips: '42"', length: '46" – 56"' },
  { size: "XXL", chest: '44"', waist: '38"', hips: '44"', length: '46" – 56"' },
  { size: "3XL", chest: '46"', waist: '40"', hips: '46"', length: '46" – 56"' },
] as const;

