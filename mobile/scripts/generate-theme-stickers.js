const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const outputDirectory = path.join(__dirname, '..', 'assets', 'theme-stickers');
const logoBase64 = fs.readFileSync(path.join(__dirname, '..', 'assets', 'pointbreak-logo.png')).toString('base64');
const themes = [
  {
    id: 'christmas',
    background: '#174B39',
    accent: '#D74A4A',
    sign: '#FFF5D9',
    ink: '#174B39',
    words: ['MERRY', 'CHRISTMAS'],
    accents: '<path d="M76 171l12 9-12 9-12-9zM340 209l10 8-10 8-10-8z" fill="#FFF5D9"/>',
  },
  {
    id: 'newYear',
    background: '#292355',
    accent: '#FFC84A',
    sign: '#FFF7E5',
    ink: '#292355',
    words: ['HAPPY', 'NEW YEAR'],
    accents: '<circle cx="84" cy="120" r="5" fill="#FFC84A"/><circle cx="337" cy="131" r="5" fill="#F36D9A"/>',
  },
  {
    id: 'easter',
    background: '#6A4D9A',
    accent: '#EEA4B8',
    sign: '#FFF8E9',
    ink: '#533B78',
    words: ['HAPPY', 'EASTER'],
    accents: '<ellipse cx="71" cy="218" rx="12" ry="17" fill="#F3CF69" transform="rotate(-24 71 218)"/><ellipse cx="348" cy="191" rx="12" ry="17" fill="#A9D6B6" transform="rotate(23 348 191)"/>',
  },
  {
    id: 'halloween',
    background: '#342247',
    accent: '#F58A32',
    sign: '#FFF2D8',
    ink: '#342247',
    words: ['HAPPY', 'HALLOWEEN'],
    accents: '<path d="M73 174v-13m-8 7h16m-14-13 12 12m0-12-12 12" stroke="#F9C75E" stroke-width="5" stroke-linecap="round"/>',
  },
  {
    id: 'fijiDay',
    background: '#154778',
    accent: '#F2C45B',
    sign: '#FFF8E6',
    ink: '#154778',
    words: ['HAPPY', 'FIJI DAY'],
    accents: '<path d="m78 180 9 7-9 7-9-7zM344 209l9 7-9 7-9-7z" fill="#FFF8E6"/>',
  },
  {
    id: 'diwali',
    background: '#442548',
    accent: '#FFC857',
    sign: '#FFF2D2',
    ink: '#442548',
    words: ['HAPPY', 'DIWALI'],
    accents: '<path d="M79 175q13-19 26 0-13 20-26 0Zm257 26q13-19 26 0-13 20-26 0Z" fill="#FFC857"/>',
  },
  {
    id: 'eid',
    background: '#194B42',
    accent: '#F2D277',
    sign: '#FFF8E6',
    ink: '#194B42',
    words: ['EID', 'MUBARAK'],
    accents: '<circle cx="82" cy="184" r="6" fill="#F2D277"/><circle cx="342" cy="199" r="6" fill="#FFF8E6"/>',
  },
  {
    id: 'festive',
    background: '#67364E',
    accent: '#FFD166',
    sign: '#FFF7E5',
    ink: '#67364E',
    words: ['ISLAND', 'FESTIVE'],
    accents: '<path d="m75 181 10-8 10 8-10 8zM333 207l10-8 10 8-10 8z" fill="#FFD166"/>',
  },
];

function makeSticker(theme) {
  const text = theme.words.map((word, index) =>
    `<tspan x="210" dy="${index === 0 ? 0 : 29}">${word}</tspan>`
  ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420" viewBox="0 0 420 420">
  <defs><clipPath id="scene"><circle cx="210" cy="210" r="194"/></clipPath></defs>
  <circle cx="210" cy="210" r="204" fill="${theme.background}" stroke="#FFF8E8" stroke-width="12"/>
  <image href="data:image/png;base64,${logoBase64}" x="30" y="50" width="360" height="360" clip-path="url(#scene)"/>
  <path d="M128 152Q147 145 165 142" fill="none" stroke="#01286C" stroke-width="14" stroke-linecap="round"/>
  <circle cx="210" cy="210" r="194" fill="none" stroke="${theme.accent}" stroke-width="4"/>
  ${theme.accents}
  <path d="M183 143Q146 116 108 88M237 143Q274 116 312 88" fill="none" stroke="#092856" stroke-width="24" stroke-linecap="round"/>
  <path d="M183 143Q146 116 108 88M237 143Q274 116 312 88" fill="none" stroke="#EE702A" stroke-width="15" stroke-linecap="round"/>
  <rect x="98" y="12" width="224" height="82" rx="17" fill="#FFF8E8" stroke="#FFF8E8" stroke-width="13"/>
  <rect x="103" y="17" width="214" height="72" rx="13" fill="${theme.sign}" stroke="${theme.accent}" stroke-width="5"/>
  <circle cx="108" cy="88" r="13" fill="#EE702A" stroke="#092856" stroke-width="4"/>
  <circle cx="312" cy="88" r="13" fill="#EE702A" stroke="#092856" stroke-width="4"/>
  <text x="210" y="47" text-anchor="middle" fill="${theme.ink}" font-family="Arial,sans-serif" font-size="22" font-weight="900">${text}</text>
  </svg>`;
}

fs.mkdirSync(outputDirectory, { recursive: true });
const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'pointbreak-theme-stickers-'));

try {
  for (const theme of themes) {
    const svgPath = path.join(tempDirectory, `${theme.id}.svg`);
    fs.writeFileSync(svgPath, makeSticker(theme), 'utf8');
    const args = [
      '--yes', 'sharp-cli',
      '--input', svgPath,
      '--output', outputDirectory,
      '--format', 'png',
    ];
    if (process.platform === 'win32') {
      const quote = (value) => `'${value.replace(/'/g, "''")}'`;
      const command = `& npx --yes sharp-cli --input ${quote(svgPath)} --output ${quote(outputDirectory)} --format png; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`;
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { stdio: 'inherit' });
    } else {
      execFileSync('npx', args, { stdio: 'inherit' });
    }
    console.log(`Created ${theme.id}.png`);
  }
} finally {
  fs.rmSync(tempDirectory, { recursive: true, force: true });
}
