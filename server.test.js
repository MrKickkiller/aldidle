const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const { STORES } = require('./assets/stores.js');
const { buildHeaders, httpGet, getMarket } = require('./server.js');

test('AH BE requests include browser-origin headers', () => {
  const headers = buildHeaders(getMarket('ah-be'), 'nl');
  assert.equal(headers.Origin, 'https://www.ah.be');
  assert.equal(headers.Referer, 'https://www.ah.be/');
  assert.equal(headers['Sec-Fetch-Site'], 'same-origin');
});

test('httpGet retries once after a 403 when browser headers are missing', async () => {
  const originalFetch = global.fetch;
  const calls = [];

  global.fetch = async (...args) => {
    const [url, options = {}] = args;
    calls.push({ url, options });
    if (calls.length === 1) {
      return {
        ok: false,
        status: 403,
        text: async () => 'Forbidden',
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => '<html>ok</html>',
    };
  };

  try {
    const response = await httpGet('https://www.ah.be/producten/product/test', { headers: { Accept: 'text/html' } });
    assert.equal(response.status, 200);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].options.headers.Origin, 'https://www.ah.be');
    assert.equal(calls[1].options.headers.Referer, 'https://www.ah.be/');
  } finally {
    global.fetch = originalFetch;
  }
});

test('httpGet retries once after a 403 even with AH browser headers already present', async () => {
  const originalFetch = global.fetch;
  const calls = [];

  global.fetch = async (...args) => {
    const [url, options = {}] = args;
    calls.push({ url, options });
    if (calls.length === 1) {
      return {
        ok: false,
        status: 403,
        text: async () => 'Forbidden',
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => '<html>ok</html>',
    };
  };

  try {
    const response = await httpGet('https://www.ah.be/sitemaps/entities/products/detail.xml', {
      headers: {
        Accept: 'application/xml,text/xml,*/*',
        Origin: 'https://www.ah.be',
        Referer: 'https://www.ah.be/',
        'Sec-Fetch-Site': 'same-origin',
      },
    });
    assert.equal(response.status, 200);
    assert.equal(calls.length, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test('AH BE parser uses priceSpecification when the main offers price is zero', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => `
      <html>
        <head>
          <script type="application/ld+json">
            {"@context":"https://schema.org","@type":"Product","name":"AH Franse baguettes reserveren | Albert Heijn","offers":{"@type":"Offer","price":"0.00","priceSpecification":{"@type":"UnitPriceSpecification","price":"1.83","priceCurrency":"EUR","unitText":"KG"}},"image":"https://example.com/image.jpg"}
          </script>
        </head>
      </html>
    `,
  });

  try {
    const product = await require('./server.js').scrapeProduct('https://www.ah.be/producten/product/wi73/ah-franse-baguettes', require('./server.js').getMarket('ah-be'), 'nl');
    assert.equal(product.price, 1.83);
    assert.match(product.name, /AH Franse baguettes/);
  } finally {
    global.fetch = originalFetch;
  }
});

test('Albert Heijn is exposed as a public store again', () => {
  assert.ok(STORES.albertheijn, 'expected the Albert Heijn store to be present');
  assert.equal(STORES.albertheijn.slug, 'albertheijn');
  assert.equal(STORES.albertheijn.defaultMarket, 'ah-be');
  assert.ok(STORES.albertheijn.markets.includes('ah-be'));
});

test('loading copy does not hardcode Aldi for non-Aldi stores', () => {
  const html = fs.readFileSync('./Aldidle.html', 'utf8');
  assert.doesNotMatch(html, /Aldi-rekken scannen|Scan des rayons Aldi|Aldi-Regale scannen/);
  assert.match(html, /getLoadingMessages|loading-msg.*currentStore\.name|brand.*loading/i);
});

test('loading skeleton closes the app and loader containers', () => {
  const html = fs.readFileSync('./Aldidle.html', 'utf8');
  assert.match(html, /<div id="app">\s*<div id="loading-screen" class="card">\s*<div class="spinner"><\/div>\s*<div class="loading-label">[\s\S]*?<\/div>\s*<p id="loading-msg">[\s\S]*?<\/p>\s*<\/div>\s*<\/div>/);
});

function mockAldiPage(body) {
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, text: async () => body });
  return () => { global.fetch = originalFetch; };
}

test('Aldi combines the header description with the sales unit', async () => {
  const restore = mockAldiPage(`
    <html>
      <head>
        <title>JUPILER® Pils, 12 st.</title>
        <meta name="description" content="Ontdek onze producten bij ALDI België. Bekijk het assortiment, productinformatie en beschikbaarheid in de winkel." />
        <meta property="og:image" content="https://s7g10.scene7.com/is/image/aldinord/3011015" />
      </head>
      <body>
        <div data-testid="product-header-description"><div class="richtext">
          <p class="richtext__paragraph">Belgische pils</p>
          <p class="richtext__paragraph">5,2 % vol.</p>
          <p class="richtext__paragraph">Dit is een regionaal artikel en is niet in elke ALDI-winkel beschikbaar.</p>
        </div></div>
        <div data-testid="tag-info"><span data-testid="tag-sales-unit">12 x 25 cl</span><span data-testid="tag-base-price">per l 3.43</span></div>
      </body>
    </html>
  `);
  try {
    const { scrapeProduct, getMarket } = require('./server.js');
    const product = await scrapeProduct('https://www.aldi.be/product/pils-12-st-3011015.html', getMarket('be'), 'nl');
    assert.equal(product.description, 'Belgische pils, 5,2 % vol. • 12 x 25 cl');
  } finally {
    restore();
  }
});

test('Aldi never picks up quantities from URLs in the raw HTML', async () => {
  const restore = mockAldiPage(`
    <html>
      <head>
        <title>Ananas</title>
        <meta name="description" content="Ontdek onze producten bij ALDI België. Bekijk het assortiment, productinformatie en beschikbaarheid in de winkel." />
        <meta property="og:image" content="https://s7g10.scene7.com/is/image/aldinord/6119" />
      </head>
      <body><img src="https://s7g10.scene7.com/is/image/aldinord/6119?wid=360" /></body>
    </html>
  `);
  try {
    const { scrapeProduct, getMarket } = require('./server.js');
    const product = await scrapeProduct('https://www.aldi.be/product/ananas-6119.html', getMarket('be'), 'nl');
    assert.doesNotMatch(product.description, /7\s*g/);
    assert.equal(product.description, '');
  } finally {
    restore();
  }
});

test('Aldi falls back to the JSON-LD description and embedded sales unit', async () => {
  const restore = mockAldiPage(`
    <html>
      <head><title>SUNSNACKS® Pop-corn</title></head>
      <body>
        <script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"SUNSNACKS® Pop-corn","description":"sucré"}</script>
        <script>self.__next_f.push([1,"{\\"salesUnit\\":\\"200 g\\"}"])</script>
      </body>
    </html>
  `);
  try {
    const { scrapeProduct, getMarket } = require('./server.js');
    const product = await scrapeProduct('https://www.aldi.be/fr/product/pop-corn-9870.html', getMarket('be'), 'fr');
    assert.equal(product.description, 'sucré • 200 g');
  } finally {
    restore();
  }
});
