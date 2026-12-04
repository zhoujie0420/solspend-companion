import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_MERCHANT_ADDRESS,
  FALLBACK_PRICES,
  SUPPORTED_FIATS,
  SUPPORTED_TOKENS,
  buildSolanaPayUri,
  convertFiatToToken,
  evaluateWalletHoldings,
  formatReceiptSummary,
  isValidSolanaAddress,
  splitBill,
} from '../src/solspend-engine.mjs';
import { generateQrMatrix, generateQrSvg } from '../docs/qr.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('1. Multi-fiat CoinGecko price conversion & token base unit precision (SOL vs USDC vs SPL)', () => {
  // Exact 1 SOL in USD -> 1_000_000_000 lamports
  const oneSol = convertFiatToToken({
    fiatAmount: FALLBACK_PRICES.solana.usd,
    fiatCurrency: 'USD',
    tokenId: 'SOL',
    prices: FALLBACK_PRICES,
  });
  assert.equal(oneSol.tokenSymbol, 'SOL');
  assert.equal(oneSol.tokenAmount, 1);
  assert.equal(oneSol.baseUnits, 1_000_000_000);
  assert.equal(oneSol.baseUnitsStr, '1000000000');
  assert.equal(oneSol.splTokenMint, null);
  assert.equal(oneSol.change24hBadge, '+4.18%');

  // USDC in JPY -> 6 decimals (micro-USDC)
  const usdcJpy = convertFiatToToken({
    fiatAmount: 1520,
    fiatCurrency: 'JPY',
    tokenId: 'usd-coin',
    prices: FALLBACK_PRICES,
  });
  assert.equal(usdcJpy.tokenSymbol, 'USDC');
  assert.equal(usdcJpy.tokenAmount, 10);
  assert.equal(usdcJpy.baseUnits, 10_000_000);
  assert.equal(usdcJpy.effectiveUsdValue, 10);
  assert.equal(usdcJpy.fiatFormatted, '¥1,520');

  // BONK (5 decimals) in EUR
  const bonkEur = convertFiatToToken({
    fiatAmount: 26.2,
    fiatCurrency: 'EUR',
    tokenId: 'BONK',
    prices: FALLBACK_PRICES,
  });
  assert.equal(bonkEur.tokenSymbol, 'BONK');
  assert.equal(bonkEur.decimals, 5);
  assert.equal(bonkEur.tokenAmount, 1_000_000);
  assert.equal(bonkEur.baseUnits, 100_000_000_000);

  // JUP & PENGU sanity + validation errors
  const jupSgd = convertFiatToToken({
    fiatAmount: 15.08,
    fiatCurrency: 'SGD',
    tokenId: 'JUP',
    prices: FALLBACK_PRICES,
  });
  assert.equal(jupSgd.tokenAmount, 10);
  assert.equal(SUPPORTED_TOKENS.PENGU.symbol, 'PENGU');
  assert.ok(SUPPORTED_FIATS.CNY);

  assert.throws(
    () => convertFiatToToken({ fiatAmount: -5, fiatCurrency: 'USD', tokenId: 'SOL' }),
    RangeError
  );
  assert.throws(
    () => convertFiatToToken({ fiatAmount: 10, fiatCurrency: 'BTC', tokenId: 'SOL' }),
    RangeError
  );
});

test('2. Group bill splitting with tip, uneven split handling, and per-person math', () => {
  // Uneven split: $100 + 0% tip / 3 people = $33.34 + $33.33 + $33.33 = $100.00
  const uneven = splitBill({
    totalFiat: 100,
    fiatCurrency: 'USD',
    tipPercent: 0,
    peopleCount: 3,
    tokenId: 'USDC',
    prices: FALLBACK_PRICES,
    merchantLabel: 'Downtown Tacos',
  });

  assert.equal(uneven.grandTotalFiat, 100);
  assert.equal(uneven.shares.length, 3);
  assert.equal(uneven.shares[0].fiatAmount, 33.34);
  assert.equal(uneven.shares[1].fiatAmount, 33.33);
  assert.equal(uneven.shares[2].fiatAmount, 33.33);
  assert.equal(uneven.shares[0].adjustedForRemainder, true);
  assert.equal(uneven.shares[1].adjustedForRemainder, false);
  const summedCents = uneven.shares.reduce((acc, s) => acc + Math.round(s.fiatAmount * 100), 0);
  assert.equal(summedCents, 10000);
  assert.match(uneven.roundingNote, /Remainder of \$0\.01/);

  // Tokyo Ramen Night in JPY with 10% tip across 4 people settled in SOL
  const ramen = splitBill({
    totalFiat: 13200,
    fiatCurrency: 'JPY',
    tipPercent: 10,
    peopleCount: 4,
    tokenId: 'SOL',
    prices: FALLBACK_PRICES,
    merchantLabel: 'Tokyo Ramen Night',
  });

  assert.equal(ramen.subtotalFiat, 13200);
  assert.equal(ramen.tipFiat, 1320);
  assert.equal(ramen.grandTotalFiat, 14520);
  assert.equal(ramen.perPersonFiat, 3630);
  assert.equal(ramen.remainderMinor, 0);
  assert.match(ramen.roundingNote, /Exact even split/);
  assert.ok(ramen.shares[0].solanaPayUri.startsWith(`solana:${DEFAULT_MERCHANT_ADDRESS}?`));
  assert.match(ramen.shares[0].solanaPayUri, /memo=solspend-split-1of4/);

  const summary = formatReceiptSummary(ramen);
  assert.match(summary.text, /Tokyo Ramen Night/);
  assert.match(summary.json, /"mode": "split"/);
});

test('3. Solana Pay URI generation (native SOL vs SPL token encoding, parameter escaping, validation errors)', () => {
  // Native SOL omits spl-token
  const solUri = buildSolanaPayUri({
    recipient: DEFAULT_MERCHANT_ADDRESS,
    amountToken: '0.250000000',
    splTokenMint: null,
    label: 'Blue Bottle Coffee',
    message: 'Iced Oat Latte #42',
    memo: 'order-42',
  });
  assert.equal(
    solUri,
    `solana:${DEFAULT_MERCHANT_ADDRESS}?amount=0.25&label=Blue%20Bottle%20Coffee&message=Iced%20Oat%20Latte%20%2342&memo=order-42`
  );
  assert.ok(!solUri.includes('spl-token='));

  // SPL token (USDC) includes spl-token mint
  const usdcUri = buildSolanaPayUri({
    recipient: DEFAULT_MERCHANT_ADDRESS,
    amountToken: 18.5,
    splTokenMint: SUPPORTED_TOKENS.USDC.mint,
    label: 'Ramen Bar',
    message: 'Lunch',
  });
  assert.ok(usdcUri.includes(`spl-token=${SUPPORTED_TOKENS.USDC.mint}`));
  assert.ok(usdcUri.includes('amount=18.5'));

  // Address validation checks
  assert.equal(isValidSolanaAddress(DEFAULT_MERCHANT_ADDRESS), true);
  assert.equal(isValidSolanaAddress('0x1234invalid'), false);
  assert.throws(
    () => buildSolanaPayUri({ recipient: 'not-a-valid-address', amountToken: 1 }),
    TypeError
  );
  assert.throws(
    () =>
      buildSolanaPayUri({
        recipient: DEFAULT_MERCHANT_ADDRESS,
        amountToken: 1,
        splTokenMint: 'bad-mint-000',
      }),
    TypeError
  );
  assert.throws(
    () => buildSolanaPayUri({ recipient: DEFAULT_MERCHANT_ADDRESS, amountToken: -1 }),
    RangeError
  );
});

test('4. Live wallet balance evaluation & src/docs engine parity check', async () => {
  const wallet = evaluateWalletHoldings({
    lamports: 12_500_000_000, // 12.5 SOL
    epochInfo: {
      epoch: 710,
      slotIndex: 216_000,
      slotsInEpoch: 432_000,
      absoluteSlot: 306_936_000,
      transactionCount: 348_000_000_000,
    },
    prices: FALLBACK_PRICES,
    fiatCurrency: 'USD',
    splBalances: [
      { tokenId: 'USDC', amount: 150 },
      { tokenId: 'JUP', amount: 100 },
    ],
  });

  assert.equal(wallet.solBalance, 12.5);
  assert.equal(wallet.fiatValue, 2317.5);
  assert.equal(wallet.totalPortfolioFiat, 2579.5);
  assert.equal(wallet.networkStatus.epoch, 710);
  assert.equal(wallet.networkStatus.epochProgressPercent, 50);
  assert.ok(wallet.purchasingPower.coffees >= 500);
  assert.ok(wallet.purchasingPower.ramenBowls >= 170);
  assert.ok(wallet.purchasingPower.weekendFlights >= 10);

  // Parity check between src/solspend-engine.mjs and docs/solspend-engine.mjs
  const srcContent = await fs.readFile(path.join(ROOT_DIR, 'src/solspend-engine.mjs'), 'utf8');
  const docsContent = await fs.readFile(path.join(ROOT_DIR, 'docs/solspend-engine.mjs'), 'utf8');
  assert.equal(srcContent, docsContent, 'src/solspend-engine.mjs and docs/solspend-engine.mjs must be identical');
});

test('5. Offline QR matrix & SVG generator handles native SOL and SPL Solana Pay URIs', () => {
  const longSplUri = buildSolanaPayUri({
    recipient: DEFAULT_MERCHANT_ADDRESS,
    amountToken: '24.5',
    splTokenMint: SUPPORTED_TOKENS.USDC.mint,
    label: 'Tokyo Ramen Night',
    message: 'Friend 1 share split across 4 people',
    memo: 'solspend-split-1of4',
  });

  const matrix = generateQrMatrix(longSplUri);
  assert.ok(matrix.version >= 5 && matrix.version <= 12);
  assert.equal(matrix.size, 17 + 4 * matrix.version);
  // Check top-left finder pattern corner and center
  assert.equal(matrix.modules[0][0], 1);
  assert.equal(matrix.modules[3][3], 1);
  assert.equal(matrix.modules[1][1], 0);
  // Check dark module at (size - 8, 8)
  assert.equal(matrix.modules[matrix.size - 8][8], 1);

  const svg = generateQrSvg(longSplUri);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('role="img"'));
  assert.ok(svg.endsWith('</svg>'));
});
