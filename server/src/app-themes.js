const APP_THEMES = {
  ocean: {
    id: 'ocean',
    name: 'Ocean Classic',
    description: 'Vitify Rides’ deep-ocean blue and bright seafoam accents.',
    decoration: '🌊 · ☀️',
    colors: {
      ocean: '#0066CC', sky: '#33AADD', sand: '#F5E6C8', sunset: '#FF6B35',
      coral: '#FF4444', foam: '#FFFFFF', deep: '#0A1628', muted: '#8899AA',
      green: '#22CC66', amber: '#FFAA00', card: '#1A2B3D', border: '#2A3B4D',
      text: '#FFFFFF', textMuted: '#8899AA',
    },
  },
  lagoon: {
    id: 'lagoon',
    name: 'Lagoon Reef',
    description: 'Clear lagoon teals with warm island-sand highlights.',
    decoration: '🐚 · 🌿',
    colors: {
      ocean: '#12A89D', sky: '#58D5C7', sand: '#F5E6C8', sunset: '#E8895F',
      coral: '#F16E58', foam: '#FFFFFF', deep: '#071E24', muted: '#8EADB0',
      green: '#61D29A', amber: '#F5C45B', card: '#12323B', border: '#28515A',
      text: '#F5FCFA', textMuted: '#A2C0C1',
    },
  },
  sunset: {
    id: 'sunset',
    name: 'Island Sunset',
    description: 'Warm sunset coral, golden light and a dusky island night.',
    decoration: '🌺 · ✨',
    colors: {
      ocean: '#F07A55', sky: '#FFB86B', sand: '#FFE2B3', sunset: '#FF6945',
      coral: '#F56F70', foam: '#FFFFFF', deep: '#241725', muted: '#B19BAE',
      green: '#79D6A0', amber: '#FFD166', card: '#382435', border: '#59384F',
      text: '#FFF8F4', textMuted: '#C6B3C1',
    },
  },
  daylight: {
    id: 'daylight',
    name: 'Fiji Daylight',
    description: 'A bright, airy island palette with deep-sea text and teal buttons.',
    decoration: '☀️ · 🌴',
    colors: {
      ocean: '#08777A', sky: '#168F91', sand: '#F5E6C8', sunset: '#D96C4E',
      coral: '#CC514C', foam: '#FFFFFF', deep: '#F1F7F5', muted: '#607A78',
      green: '#18764F', amber: '#A36500', card: '#FFFFFF', border: '#CFDFDA',
      text: '#173337', textMuted: '#607A78',
    },
  },
  wetSeason: {
    id: 'wetSeason',
    name: 'Fiji Wet Season',
    description: 'Rain-washed blues and lush greens for Fiji’s warmer, wetter months.',
    decoration: '🌧️ · 🌿',
    colors: {
      ocean: '#1686A6', sky: '#59C7D3', sand: '#E8E2C9', sunset: '#E58B68',
      coral: '#EC7967', foam: '#FFFFFF', deep: '#091E2B', muted: '#8BA8B6',
      green: '#58B981', amber: '#E4BD62', card: '#142F40', border: '#2A4D5D',
      text: '#F6FBFC', textMuted: '#A3BAC4',
    },
  },
  drySeason: {
    id: 'drySeason',
    name: 'Fiji Dry Season',
    description: 'Bright island skies, clear water and sunny golden accents.',
    decoration: '☀️ · 🌊',
    colors: {
      ocean: '#087BAA', sky: '#52C2E5', sand: '#FFF0C9', sunset: '#F29A51',
      coral: '#F16A5B', foam: '#FFFFFF', deep: '#08233B', muted: '#8AA7BB',
      green: '#4BC58A', amber: '#FFC857', card: '#123652', border: '#28516B',
      text: '#F7FCFF', textMuted: '#A6C0D0',
    },
  },
  christmas: {
    id: 'christmas',
    stickerId: 'christmas',
    name: 'Christmas in Fiji',
    description: 'Merry Christmas, bula! Island greenery, festive coral and warm golden lights.',
    greeting: 'Merry Christmas, bula!',
    decoration: '🎅 · 🎄 · 🌺 · 🎁 · ✨',
    colors: {
      ocean: '#43B978', sky: '#8BD7A8', sand: '#F8E8B9', sunset: '#D9564F',
      coral: '#ED6862', foam: '#FFFFFF', deep: '#14271F', muted: '#93AA9D',
      green: '#51CC7D', amber: '#F2C65B', card: '#203A2E', border: '#3B5A48',
      text: '#F7FFF8', textMuted: '#B1C4B7',
    },
  },
  festive: {
    id: 'festive',
    stickerId: 'festive',
    name: 'Island Festive',
    description: 'A bright celebration palette for holidays and special occasions.',
    greeting: 'Island vibes, festive times!',
    decoration: '🎁 · 🌺 · 🎉',
    colors: {
      ocean: '#E36C83', sky: '#F7C05D', sand: '#FFE5BD', sunset: '#FA775C',
      coral: '#F46D74', foam: '#FFFFFF', deep: '#291A31', muted: '#B19CAD',
      green: '#65C9A1', amber: '#FFD166', card: '#3E2947', border: '#66466B',
      text: '#FFF9FC', textMuted: '#C8B7C7',
    },
  },
  newYear: {
    id: 'newYear',
    stickerId: 'newYear',
    name: 'New Year Lights',
    description: 'Night-sky indigo with sparkling violet, pink and gold.',
    greeting: 'Happy New Year, bula!',
    decoration: '🎆 · ✨',
    colors: {
      ocean: '#8878FF', sky: '#D5B8FF', sand: '#FFE6B8', sunset: '#E96CBE',
      coral: '#FF7898', foam: '#FFFFFF', deep: '#17162F', muted: '#9E9AB8',
      green: '#75D3A3', amber: '#FFD166', card: '#272647', border: '#4C4A75',
      text: '#F9F7FF', textMuted: '#B9B7CF',
    },
  },
  easter: {
    id: 'easter',
    stickerId: 'easter',
    name: 'Easter Bloom',
    description: 'Soft island florals, fresh greens and gentle sunrise colors.',
    greeting: 'Happy Easter, bula!',
    decoration: '🐣 · 🌸',
    colors: {
      ocean: '#A28AD8', sky: '#BFE6D3', sand: '#FFE7C9', sunset: '#EFA3B2',
      coral: '#E77D9D', foam: '#FFFFFF', deep: '#24213A', muted: '#A59CB8',
      green: '#84C7A0', amber: '#F2CC79', card: '#34304E', border: '#554E70',
      text: '#FCF9FF', textMuted: '#C2BACF',
    },
  },
  halloween: {
    id: 'halloween',
    stickerId: 'halloween',
    name: 'Halloween Night',
    description: 'Midnight violet with pumpkin orange and a moonlit glow.',
    greeting: 'Happy Halloween, bula!',
    decoration: '🎃 · 👻',
    colors: {
      ocean: '#A766D3', sky: '#D19BEC', sand: '#FFD78A', sunset: '#FF7A25',
      coral: '#F05A55', foam: '#FFFFFF', deep: '#1B1527', muted: '#A196AD',
      green: '#91C85D', amber: '#FFB347', card: '#2C203A', border: '#50365F',
      text: '#FFF9F2', textMuted: '#C0B5C9',
    },
  },
  fijiDay: {
    id: 'fijiDay',
    stickerId: 'fijiDay',
    name: 'Fiji Day',
    description: 'Deep Pacific blues, island white and a proud coral accent.',
    greeting: 'Happy Fiji Day, bula!',
    decoration: '🇫🇯 · 🌺',
    colors: {
      ocean: '#2483B5', sky: '#76BCE5', sand: '#F5E8CF', sunset: '#D94E55',
      coral: '#E34F58', foam: '#FFFFFF', deep: '#092A47', muted: '#8FAABC',
      green: '#4FC18C', amber: '#F2C45B', card: '#123956', border: '#2A5878',
      text: '#F7FBFF', textMuted: '#A9C0D0',
    },
  },
  diwali: {
    id: 'diwali',
    stickerId: 'diwali',
    name: 'Diwali Lights',
    description: 'Rich plum, lantern gold and the glow of celebration.',
    greeting: 'Happy Diwali, bula!',
    decoration: '🪔 · ✨',
    colors: {
      ocean: '#D18B35', sky: '#FFCF70', sand: '#FFE7B7', sunset: '#EB783D',
      coral: '#E65C50', foam: '#FFFFFF', deep: '#1C172E', muted: '#A59AAF',
      green: '#82C786', amber: '#FFC857', card: '#302440', border: '#604765',
      text: '#FFFAF1', textMuted: '#C4B8CB',
    },
  },
  eid: {
    id: 'eid',
    stickerId: 'eid',
    name: 'Eid Celebration',
    description: 'Emerald greens and crescent-moon gold for a joyful celebration.',
    greeting: 'Eid Mubarak, bula!',
    decoration: '🌙 · ✨',
    colors: {
      ocean: '#329C73', sky: '#7AD0A5', sand: '#F8E8B8', sunset: '#D8A357',
      coral: '#DF8972', foam: '#FFFFFF', deep: '#102921', muted: '#91AA9B',
      green: '#65C990', amber: '#EFC564', card: '#1D3A2E', border: '#3F604D',
      text: '#F6FFF8', textMuted: '#B0C7B6',
    },
  },
};

const DEFAULT_APP_THEME = 'ocean';

function getActiveAppThemeId(db) {
  const row = db.prepare("SELECT value FROM app_settings WHERE key='theme'").get();
  return row && Object.prototype.hasOwnProperty.call(APP_THEMES, row.value) ? row.value : DEFAULT_APP_THEME;
}

module.exports = { APP_THEMES, DEFAULT_APP_THEME, getActiveAppThemeId };
