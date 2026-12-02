const WEBSITE_COVER_PRESETS = [
  {
    id: 'classic',
    name: 'Pointbreak Original',
    imageUrl: '/seasonal-covers/pointbreak-original.png',
    heroImageUrl: null,
    websiteThemePreset: 'custom',
    websiteThemeLabel: 'Ocean classic',
    appThemeId: 'ocean',
  },
  {
    id: 'hibiscus-festival',
    name: 'Hibiscus Festival',
    imageUrl: '/seasonal-covers/hibiscus-festival.jpg',
    heroImageUrl: '/seasonal-covers/hibiscus-festival.jpg',
    websiteThemePreset: 'coral',
    websiteThemeLabel: 'Coral sunset',
    appThemeId: 'festive',
  },
  {
    id: 'bula-festival',
    name: 'Bula Festival',
    imageUrl: '/seasonal-covers/bula-festival.jpg',
    heroImageUrl: '/seasonal-covers/bula-festival.jpg',
    websiteThemePreset: 'lagoon',
    websiteThemeLabel: 'Lagoon',
    appThemeId: 'lagoon',
  },
  {
    id: 'easter',
    name: 'Easter',
    imageUrl: '/seasonal-covers/easter.jpg',
    heroImageUrl: '/seasonal-covers/easter.jpg',
    websiteThemePreset: 'easter',
    websiteThemeLabel: 'Easter',
    appThemeId: 'easter',
  },
  {
    id: 'valentines-day',
    name: "Valentine's Day",
    imageUrl: '/seasonal-covers/valentines-day.jpg',
    heroImageUrl: '/seasonal-covers/valentines-day.jpg',
    websiteThemePreset: 'valentines',
    websiteThemeLabel: "Valentine's Day",
    appThemeId: 'festive',
  },
  {
    id: 'fiji-day',
    name: 'Fiji Day',
    imageUrl: '/seasonal-covers/fiji-day.jpg',
    heroImageUrl: '/seasonal-covers/fiji-day.jpg',
    websiteThemePreset: 'fiji-day',
    websiteThemeLabel: 'Fiji Day',
    appThemeId: 'fijiDay',
  },
  {
    id: 'new-year',
    name: 'New Year',
    imageUrl: '/seasonal-covers/new-year.jpg',
    heroImageUrl: '/seasonal-covers/new-year.jpg',
    websiteThemePreset: 'new-year',
    websiteThemeLabel: 'New Year',
    appThemeId: 'newYear',
  },
  {
    id: 'eid',
    name: 'Eid',
    imageUrl: '/seasonal-covers/eid.jpg',
    heroImageUrl: '/seasonal-covers/eid.jpg',
    websiteThemePreset: 'eid',
    websiteThemeLabel: 'Eid',
    appThemeId: 'eid',
  },
  {
    id: 'diwali',
    name: 'Diwali',
    imageUrl: '/seasonal-covers/diwali.jpg',
    heroImageUrl: '/seasonal-covers/diwali.jpg',
    websiteThemePreset: 'diwali',
    websiteThemeLabel: 'Diwali',
    appThemeId: 'diwali',
  },
  {
    id: 'halloween',
    name: 'Halloween',
    imageUrl: '/seasonal-covers/halloween.jpg',
    heroImageUrl: '/seasonal-covers/halloween.jpg',
    websiteThemePreset: 'halloween',
    websiteThemeLabel: 'Halloween',
    appThemeId: 'halloween',
  },
  {
    id: 'christmas',
    name: 'Christmas',
    imageUrl: '/seasonal-covers/christmas.jpg',
    heroImageUrl: '/seasonal-covers/christmas.jpg',
    websiteThemePreset: 'christmas',
    websiteThemeLabel: 'Christmas',
    appThemeId: 'christmas',
  },
];

const WEBSITE_COVER_PRESETS_BY_ID = new Map(
  WEBSITE_COVER_PRESETS.map((preset) => [preset.id, preset])
);

function getWebsiteCoverPreset(id) {
  return WEBSITE_COVER_PRESETS_BY_ID.get(id) || null;
}

function getWebsiteCoverPresetsForAdmin() {
  return WEBSITE_COVER_PRESETS.map((preset) => ({
    id: preset.id,
    name: preset.name,
    imageUrl: preset.imageUrl,
    websiteThemePreset: preset.websiteThemePreset,
    websiteThemeLabel: preset.websiteThemeLabel,
  }));
}

function getWebsiteHeroImageUrl(content) {
  if (content.heroImagePreset) {
    const preset = getWebsiteCoverPreset(content.heroImagePreset);
    return preset ? preset.heroImageUrl : null;
  }
  return content.heroImageId
    ? `/api/website/media/${encodeURIComponent(content.heroImageId)}`
    : null;
}

module.exports = {
  getWebsiteCoverPreset,
  getWebsiteCoverPresetsForAdmin,
  getWebsiteHeroImageUrl,
};
