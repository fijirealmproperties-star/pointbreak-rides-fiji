const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_WEBSITE_CONTENT, rebrandWebsiteText } = require('../src/website-content');

test('default website content uses Vitify Rides branding', () => {
  assert.equal(DEFAULT_WEBSITE_CONTENT.aboutBody.startsWith('Vitify Rides'), true);
  assert.equal(DEFAULT_WEBSITE_CONTENT.contactEmail, 'pointbreakfj@gmail.com');
});

test('rebrands saved website copy without changing contact details or identifiers', () => {
  const result = rebrandWebsiteText({
    aboutBody: 'Pointbreak Fiji Rides welcomes you.',
    driverTitle: 'Pointbreak Driver',
    ridesKicker: 'THE POINTBREAK FEELING',
    brand: 'POINTBREAK FIJI RIDES',
    newsBody: 'pointbreak is ready for Fiji.',
    contactEmail: 'pointbreakfj@gmail.com',
    downloadUrl: 'https://pointbreakridesfj.site.je/download/',
    aboutImageId: 'pointbreak-original',
  });

  assert.deepEqual(result, {
    aboutBody: 'Vitify Rides welcomes you.',
    driverTitle: 'Vitify Driver',
    ridesKicker: 'THE VITIFY FEELING',
    brand: 'VITIFY RIDES',
    newsBody: 'Vitify is ready for Fiji.',
    contactEmail: 'pointbreakfj@gmail.com',
    downloadUrl: 'https://pointbreakridesfj.site.je/download/',
    aboutImageId: 'pointbreak-original',
  });
});
