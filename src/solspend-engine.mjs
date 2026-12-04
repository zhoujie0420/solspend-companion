/**
 * SolSpend Companion — Core pure calculation, Solana Pay URI, and wallet evaluation engine.
 * Shared identically between `src/solspend-engine.mjs` (Node tests) and `docs/solspend-engine.mjs` (Browser).
 * Zero external dependencies.
 */

export const DEFAULT_MERCHANT_ADDRESS = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';

export const SUPPORTED_TOKENS = Object.freeze({
  SOL: Object.freeze({
    id: 'solana',
    symbol: 'SOL',
    name: 'Solana',
    mint: null,
    decimals: 9,
    isNative: true,
    badgeColor: '#9945FF',
  }),
  USDC: Object.freeze({
    id: 'usd-coin',
    symbol: 'USDC',
    name: 'USD Coin',
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    decimals: 6,
    isNative: false,
    badgeColor: '#2775CA',
  }),
  BONK: Object.freeze({
    id: 'bonk',
    symbol: 'BONK',
    name: 'Bonk',
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    decimals: 5,
    isNative: false,
    badgeColor: '#F59E0B',
  }),
  JUP: Object.freeze({
    id: 'jupiter-exchange-solana',
    symbol: 'JUP',
    name: 'Jupiter',
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    decimals: 6,
    isNative: false,
    badgeColor: '#16A34A',
  }),
  RAY: Object.freeze({
    id: 'raydium',
    symbol: 'RAY',
    name: 'Raydium',
    mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
    decimals: 6,
    isNative: false,
    badgeColor: '#6366F1',
  }),
  PENGU: Object.freeze({
    id: 'pudgy-penguins',
    symbol: 'PENGU',
    name: 'Pudgy Penguins',
    mint: '2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv',
    decimals: 6,
    isNative: false,
    badgeColor: '#0EA5E9',
  }),
});

export const SUPPORTED_FIATS = Object.freeze({
  USD: Object.freeze({ code: 'USD', symbol: '$', name: 'US Dollar', decimals: 2 }),
  EUR: Object.freeze({ code: 'EUR', symbol: '€', name: 'Euro', decimals: 2 }),
  GBP: Object.freeze({ code: 'GBP', symbol: '£', name: 'British Pound', decimals: 2 }),
  JPY: Object.freeze({ code: 'JPY', symbol: '¥', name: 'Japanese Yen', decimals: 0 }),
  SGD: Object.freeze({ code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', decimals: 2 }),
  CNY: Object.freeze({ code: 'CNY', symbol: '¥', name: 'Chinese Yuan', decimals: 2 }),
});

export const FALLBACK_PRICES = Object.freeze({
  solana: Object.freeze({
    usd: 185.4,
    eur: 171.2,
    gbp: 146.5,
    jpy: 28180,
    sgd: 249.6,
    cny: 1344.2,
    usd_24h_change: 4.18,
  }),
  'usd-coin': Object.freeze({
    usd: 1.0,
    eur: 0.923,
    gbp: 0.79,
    jpy: 152.0,
    sgd: 1.346,
    cny: 7.25,
    usd_24h_change: 0.01,
  }),
  bonk: Object.freeze({
    usd: 0.0000284,
    eur: 0.0000262,
    gbp: 0.0000224,
    jpy: 0.00431,
    sgd: 0.0000382,
    cny: 0.000206,
    usd_24h_change: 7.64,
  }),
  'jupiter-exchange-solana': Object.freeze({
    usd: 1.12,
    eur: 1.034,
    gbp: 0.885,
    jpy: 170.2,
    sgd: 1.508,
    cny: 8.12,
    usd_24h_change: 2.95,
  }),
  raydium: Object.freeze({
    usd: 4.85,
    eur: 4.48,
    gbp: 3.83,
    jpy: 737.2,
    sgd: 6.53,
    cny: 35.16,
    usd_24h_change: -1.42,
  }),
  'pudgy-penguins': Object.freeze({
    usd: 0.0315,
    eur: 0.0291,
    gbp: 0.0249,
    jpy: 4.79,
    sgd: 0.0424,
    cny: 0.228,
    usd_24h_change: 5.31,
  }),
});

const BASE58_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Resolve a token descriptor by symbol (e.g. 'SOL') or CoinGecko id (e.g. 'solana').
 */
export function resolveToken(tokenId) {
  if (!tokenId || typeof tokenId !== 'string') {
    throw new TypeError('tokenId must be a non-empty string');
  }
  const upper = tokenId.trim().toUpperCase();
  if (SUPPORTED_TOKENS[upper]) {
    return SUPPORTED_TOKENS[upper];
  }
  const lower = tokenId.trim().toLowerCase();
  const byId = Object.values(SUPPORTED_TOKENS).find((t) => t.id === lower);
  if (!byId) {
    throw new RangeError(`Unsupported token: ${tokenId}`);
  }
  return byId;
}

/**
 * Resolve a fiat descriptor by code (e.g. 'USD', 'jpy').
 */
export function resolveFiat(fiatCurrency) {
  if (!fiatCurrency || typeof fiatCurrency !== 'string') {
    throw new TypeError('fiatCurrency must be a non-empty string');
  }
  const upper = fiatCurrency.trim().toUpperCase();
  const fiat = SUPPORTED_FIATS[upper];
  if (!fiat) {
    throw new RangeError(`Unsupported fiat currency: ${fiatCurrency}`);
  }
  return fiat;
}

/**
 * Round a floating point value to a fixed number of decimal places cleanly.
 */
export function roundToDecimals(value, decimals) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Format a numeric token amount without scientific notation and without trailing zeros.
 */
export function formatTokenAmount(amount, decimals = 6) {
  if (!Number.isFinite(amount) || amount <= 0) return '0';
  const fixed = amount.toFixed(decimals);
  return fixed.replace(/\.?0+$/, '') || '0';
}

/**
 * Format a fiat amount with symbol and currency-appropriate decimal places.
 */
export function formatFiat(amount, fiatCurrency = 'USD') {
  const fiat = resolveFiat(fiatCurrency);
  const rounded = roundToDecimals(amount, fiat.decimals);
  const absFormatted = Math.abs(rounded).toLocaleString('en-US', {
    minimumFractionDigits: fiat.decimals,
    maximumFractionDigits: fiat.decimals,
  });
  return rounded < 0 ? `-${fiat.symbol}${absFormatted}` : `${fiat.symbol}${absFormatted}`;
}

/**
 * Validate a Solana base58 public key / address string.
 */
export function isValidSolanaAddress(address) {
  return typeof address === 'string' && BASE58_ADDRESS_RE.test(address.trim());
}

function getPriceEntry(token, fiat, prices) {
  const source = prices && typeof prices === 'object' ? prices : FALLBACK_PRICES;
  const entry = source[token.id] || FALLBACK_PRICES[token.id];
  if (!entry) {
    throw new RangeError(`Missing price data for token ${token.id}`);
  }
  const fiatKey = fiat.code.toLowerCase();
  const unitPriceFiat = Number(entry[fiatKey]);
  if (!Number.isFinite(unitPriceFiat) || unitPriceFiat <= 0) {
    throw new RangeError(`Missing valid ${fiat.code} price for token ${token.symbol}`);
  }
  const unitPriceUsd = Number(entry.usd ?? FALLBACK_PRICES[token.id]?.usd ?? 0);
  const rawChange =
    entry[`${fiatKey}_24h_change`] ?? entry.usd_24h_change ?? FALLBACK_PRICES[token.id]?.usd_24h_change ?? 0;
  const change24h = Number.isFinite(Number(rawChange)) ? roundToDecimals(Number(rawChange), 2) : 0;

  return { unitPriceFiat, unitPriceUsd, change24h };
}

function toBaseUnits(tokenAmount, decimals) {
  const fixed = Math.max(0, tokenAmount).toFixed(decimals);
  const [wholePart, fracPart = ''] = fixed.split('.');
  const paddedFrac = fracPart.padEnd(decimals, '0').slice(0, decimals);
  const combined = BigInt(`${wholePart}${paddedFrac}`);
  const safeNum = combined <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(combined) : combined.toString();
  return {
    baseUnits: safeNum,
    baseUnitsStr: combined.toString(),
  };
}

/**
 * Convert a consumer fiat bill into exact token units + lamports/SPL base units + USD value + 24h badge.
 */
export function convertFiatToToken({ fiatAmount, fiatCurrency = 'USD', tokenId = 'SOL', prices = FALLBACK_PRICES }) {
  const numericAmount = Number(fiatAmount);
  if (!Number.isFinite(numericAmount) || numericAmount < 0) {
    throw new RangeError('fiatAmount must be a non-negative finite number');
  }

  const fiat = resolveFiat(fiatCurrency);
  const token = resolveToken(tokenId);
  const { unitPriceFiat, unitPriceUsd, change24h } = getPriceEntry(token, fiat, prices);

  const rawTokenAmount = numericAmount / unitPriceFiat;
  const tokenAmount = roundToDecimals(rawTokenAmount, token.decimals);
  const { baseUnits, baseUnitsStr } = toBaseUnits(tokenAmount, token.decimals);
  const effectiveUsdValue = roundToDecimals(tokenAmount * unitPriceUsd, 2);

  const sign = change24h > 0 ? '+' : '';
  const change24hBadge = `${sign}${change24h.toFixed(2)}%`;

  return {
    fiatAmount: roundToDecimals(numericAmount, fiat.decimals),
    fiatCurrency: fiat.code,
    fiatFormatted: formatFiat(numericAmount, fiat.code),
    tokenId: token.id,
    tokenSymbol: token.symbol,
    tokenName: token.name,
    splTokenMint: token.mint,
    decimals: token.decimals,
    unitPriceFiat,
    unitPriceUsd,
    tokenAmount,
    tokenAmountFormatted: formatTokenAmount(tokenAmount, token.decimals),
    baseUnits,
    baseUnitsStr,
    effectiveUsdValue,
    change24h,
    change24hBadge,
  };
}

/**
 * Build a spec-compliant Solana Pay transfer request URI:
 * `solana:<recipient>?amount=...&spl-token=...&label=...&message=...&memo=...`
 * Omits `spl-token` for native SOL.
 */
export function buildSolanaPayUri({
  recipient,
  amountToken,
  splTokenMint = null,
  label = '',
  message = '',
  memo = '',
}) {
  if (!isValidSolanaAddress(recipient)) {
    throw new TypeError('Invalid Solana recipient address: expected a 32-44 character base58 public key');
  }
  const cleanRecipient = recipient.trim();
  const params = [];

  if (amountToken !== undefined && amountToken !== null && amountToken !== '') {
    const num = Number(amountToken);
    if (!Number.isFinite(num) || num < 0) {
      throw new RangeError('amountToken must be a non-negative finite number');
    }
    if (num > 0) {
      const formatted = typeof amountToken === 'string' && !amountToken.includes('e')
        ? amountToken.trim().replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '')
        : formatTokenAmount(num, 9);
      params.push(`amount=${encodeURIComponent(formatted)}`);
    }
  }

  if (splTokenMint) {
    if (!isValidSolanaAddress(splTokenMint)) {
      throw new TypeError('Invalid splTokenMint address: expected a valid base58 mint public key');
    }
    params.push(`spl-token=${encodeURIComponent(splTokenMint.trim())}`);
  }

  if (label && String(label).trim()) {
    params.push(`label=${encodeURIComponent(String(label).trim())}`);
  }
  if (message && String(message).trim()) {
    params.push(`message=${encodeURIComponent(String(message).trim())}`);
  }
  if (memo && String(memo).trim()) {
    params.push(`memo=${encodeURIComponent(String(memo).trim())}`);
  }

  return params.length > 0 ? `solana:${cleanRecipient}?${params.join('&')}` : `solana:${cleanRecipient}`;
}

/**
 * Split a group bill evenly across N friends, calculating tip, per-person fiat & token shares,
 * rounding remainder note, and individual Solana Pay URIs.
 */
export function splitBill({
  totalFiat,
  fiatCurrency = 'USD',
  tipPercent = 0,
  peopleCount = 2,
  tokenId = 'SOL',
  prices = FALLBACK_PRICES,
  merchantLabel = 'SolSpend Group Split',
  recipient = DEFAULT_MERCHANT_ADDRESS,
}) {
  const bill = Number(totalFiat);
  const tipPct = Number(tipPercent);
  const count = Number(peopleCount);

  if (!Number.isFinite(bill) || bill <= 0) {
    throw new RangeError('totalFiat must be a positive finite number');
  }
  if (!Number.isFinite(tipPct) || tipPct < 0 || tipPct > 100) {
    throw new RangeError('tipPercent must be between 0 and 100');
  }
  if (!Number.isInteger(count) || count < 1 || count > 50) {
    throw new RangeError('peopleCount must be an integer between 1 and 50');
  }

  const fiat = resolveFiat(fiatCurrency);
  const token = resolveToken(tokenId);
  const safeRecipient = isValidSolanaAddress(recipient) ? recipient.trim() : DEFAULT_MERCHANT_ADDRESS;

  const subtotalFiat = roundToDecimals(bill, fiat.decimals);
  const tipFiat = roundToDecimals((subtotalFiat * tipPct) / 100, fiat.decimals);
  const grandTotalFiat = roundToDecimals(subtotalFiat + tipFiat, fiat.decimals);

  const minorUnit = 10 ** fiat.decimals;
  const totalMinor = Math.round(grandTotalFiat * minorUnit);
  const baseShareMinor = Math.floor(totalMinor / count);
  const remainderMinor = totalMinor - baseShareMinor * count;

  const perPersonFiatNominal = roundToDecimals(grandTotalFiat / count, fiat.decimals);
  const totalConversion = convertFiatToToken({
    fiatAmount: grandTotalFiat,
    fiatCurrency: fiat.code,
    tokenId: token.symbol,
    prices,
  });

  const shares = [];
  for (let i = 0; i < count; i += 1) {
    const extraMinor = i < remainderMinor ? 1 : 0;
    const shareFiat = (baseShareMinor + extraMinor) / minorUnit;
    const conversion = convertFiatToToken({
      fiatAmount: shareFiat,
      fiatCurrency: fiat.code,
      tokenId: token.symbol,
      prices,
    });

    const friendLabel = `Friend ${i + 1}`;
    const solanaPayUri = buildSolanaPayUri({
      recipient: safeRecipient,
      amountToken: conversion.tokenAmountFormatted,
      splTokenMint: token.mint,
      label: merchantLabel,
      message: `${merchantLabel} — ${friendLabel} (${conversion.fiatFormatted})`,
      memo: `solspend-split-${i + 1}of${count}`,
    });

    shares.push({
      index: i + 1,
      label: friendLabel,
      fiatAmount: shareFiat,
      fiatFormatted: conversion.fiatFormatted,
      tokenAmount: conversion.tokenAmount,
      tokenAmountFormatted: conversion.tokenAmountFormatted,
      baseUnits: conversion.baseUnits,
      baseUnitsStr: conversion.baseUnitsStr,
      effectiveUsdValue: conversion.effectiveUsdValue,
      adjustedForRemainder: extraMinor > 0,
      solanaPayUri,
    });
  }

  const remainderFiat = roundToDecimals(remainderMinor / minorUnit, fiat.decimals);
  const roundingNote =
    remainderMinor === 0
      ? 'Exact even split with zero rounding remainder.'
      : `Remainder of ${formatFiat(remainderFiat, fiat.code)} distributed (+${formatFiat(1 / minorUnit, fiat.code)} each to first ${remainderMinor} ${remainderMinor === 1 ? 'person' : 'people'}) so shares sum to ${formatFiat(grandTotalFiat, fiat.code)}.`;

  return {
    merchantLabel: String(merchantLabel || 'SolSpend Group Split').trim(),
    recipient: safeRecipient,
    fiatCurrency: fiat.code,
    tokenSymbol: token.symbol,
    tokenId: token.id,
    splTokenMint: token.mint,
    peopleCount: count,
    tipPercent: tipPct,
    subtotalFiat,
    tipFiat,
    grandTotalFiat,
    grandTotalFormatted: formatFiat(grandTotalFiat, fiat.code),
    perPersonFiat: shares[0].fiatAmount,
    perPersonFiatNominal,
    perPersonFiatFormatted: shares[0].fiatFormatted,
    perPersonToken: shares[0].tokenAmount,
    perPersonTokenFormatted: shares[0].tokenAmountFormatted,
    totalToken: totalConversion.tokenAmount,
    totalTokenFormatted: totalConversion.tokenAmountFormatted,
    remainderMinor,
    remainderFiat,
    roundingNote,
    shares,
  };
}

/**
 * Evaluate on-chain SOL lamports + optional Solana epochInfo into consumer purchasing power
 * and network congestion/fee status using CoinGecko prices.
 */
export function evaluateWalletHoldings({
  lamports,
  epochInfo = null,
  prices = FALLBACK_PRICES,
  fiatCurrency = 'USD',
  splBalances = [],
}) {
  const numericLamports = Number(lamports);
  if (!Number.isFinite(numericLamports) || numericLamports < 0) {
    throw new RangeError('lamports must be a non-negative finite number');
  }

  const fiat = resolveFiat(fiatCurrency);
  const solToken = SUPPORTED_TOKENS.SOL;
  const { unitPriceFiat, unitPriceUsd, change24h } = getPriceEntry(solToken, fiat, prices);

  const solBalance = roundToDecimals(numericLamports / 1e9, 9);
  const fiatValue = roundToDecimals(solBalance * unitPriceFiat, fiat.decimals);
  const usdValue = roundToDecimals(solBalance * unitPriceUsd, 2);

  // Estimate 24h change in fiat value based on CoinGecko 24h % change
  const prevMultiplier = 1 + change24h / 100;
  const delta24hFiat =
    prevMultiplier > 0 ? roundToDecimals(fiatValue - fiatValue / prevMultiplier, fiat.decimals) : 0;

  let splFiatTotal = 0;
  const evaluatedSpl = [];
  if (Array.isArray(splBalances)) {
    for (const item of splBalances) {
      if (!item || !item.tokenId) continue;
      const amt = Number(item.amount ?? 0);
      if (!Number.isFinite(amt) || amt < 0) continue;
      const tok = resolveToken(item.tokenId);
      const tokPrice = getPriceEntry(tok, fiat, prices);
      const itemFiat = roundToDecimals(amt * tokPrice.unitPriceFiat, fiat.decimals);
      splFiatTotal += itemFiat;
      evaluatedSpl.push({
        symbol: tok.symbol,
        name: tok.name,
        amount: amt,
        fiatValue: itemFiat,
        fiatFormatted: formatFiat(itemFiat, fiat.code),
        change24h: tokPrice.change24h,
      });
    }
  }

  const totalPortfolioFiat = roundToDecimals(fiatValue + splFiatTotal, fiat.decimals);
  const totalPortfolioUsd =
    unitPriceFiat > 0 ? roundToDecimals(usdValue + (splFiatTotal * unitPriceUsd) / unitPriceFiat, 2) : usdValue;

  const purchasingPower = {
    coffees: Math.floor(totalPortfolioUsd / 5),
    ramenBowls: Math.floor(totalPortfolioUsd / 15),
    movieTickets: Math.floor(totalPortfolioUsd / 18),
    weekendFlights: Math.floor(totalPortfolioUsd / 250),
  };

  let networkStatus = {
    epoch: null,
    absoluteSlot: null,
    slotIndex: null,
    slotsInEpoch: null,
    epochProgressPercent: null,
    transactionCount: null,
    congestionLabel: 'Mainnet Ready',
    estimatedFeeSol: 0.000005,
    estimatedFeeUsd: roundToDecimals(0.000005 * unitPriceUsd, 6),
  };

  if (epochInfo && typeof epochInfo === 'object') {
    const epoch = Number(epochInfo.epoch);
    const slotIndex = Number(epochInfo.slotIndex);
    const slotsInEpoch = Number(epochInfo.slotsInEpoch);
    const progress =
      Number.isFinite(slotIndex) && Number.isFinite(slotsInEpoch) && slotsInEpoch > 0
        ? roundToDecimals((slotIndex / slotsInEpoch) * 100, 1)
        : null;

    networkStatus = {
      epoch: Number.isFinite(epoch) ? epoch : null,
      absoluteSlot: Number.isFinite(Number(epochInfo.absoluteSlot)) ? Number(epochInfo.absoluteSlot) : null,
      slotIndex: Number.isFinite(slotIndex) ? slotIndex : null,
      slotsInEpoch: Number.isFinite(slotsInEpoch) ? slotsInEpoch : null,
      epochProgressPercent: progress,
      transactionCount: Number.isFinite(Number(epochInfo.transactionCount))
        ? Number(epochInfo.transactionCount)
        : null,
      congestionLabel: progress !== null && progress > 98 ? 'Epoch Rollover Soon' : 'Smooth & Fast (~400ms)',
      estimatedFeeSol: 0.000005,
      estimatedFeeUsd: roundToDecimals(0.000005 * unitPriceUsd, 6),
    };
  }

  return {
    lamports: Math.round(numericLamports),
    solBalance,
    solFormatted: formatTokenAmount(solBalance, 4),
    fiatCurrency: fiat.code,
    fiatValue,
    fiatFormatted: formatFiat(fiatValue, fiat.code),
    usdValue,
    change24h,
    delta24hFiat,
    delta24hFormatted: `${delta24hFiat >= 0 ? '+' : ''}${formatFiat(delta24hFiat, fiat.code)}`,
    splBalances: evaluatedSpl,
    totalPortfolioFiat,
    totalPortfolioFormatted: formatFiat(totalPortfolioFiat, fiat.code),
    totalPortfolioUsd,
    purchasingPower,
    networkStatus,
  };
}

/**
 * Format a checkout, group split, or wallet snapshot receipt into shareable text and JSON.
 */
export function formatReceiptSummary(receipt) {
  if (!receipt || typeof receipt !== 'object') {
    throw new TypeError('receipt must be an object');
  }

  const timestamp = receipt.timestamp || new Date().toISOString();
  const mode = receipt.mode || (Array.isArray(receipt.shares) ? 'split' : 'pay');

  let lines = [];
  if (mode === 'split') {
    lines = [
      `SolSpend Companion — Group Bill Split`,
      `Merchant: ${receipt.merchantLabel || 'SolSpend Split'}`,
      `Total: ${receipt.grandTotalFormatted || formatFiat(receipt.grandTotalFiat || 0, receipt.fiatCurrency || 'USD')} (Tip ${receipt.tipPercent ?? 0}%)`,
      `Settled in: ${receipt.totalTokenFormatted} ${receipt.tokenSymbol} (${receipt.peopleCount} people)`,
      `Per person: ${receipt.perPersonFiatFormatted} (~${receipt.perPersonTokenFormatted} ${receipt.tokenSymbol})`,
      `Note: ${receipt.roundingNote || ''}`,
      `--- Shares ---`,
      ...(receipt.shares || []).map(
        (s) => `${s.label}: ${s.fiatFormatted} -> ${s.tokenAmountFormatted} ${receipt.tokenSymbol} | ${s.solanaPayUri}`
      ),
      `Timestamp: ${timestamp}`,
    ];
  } else if (mode === 'wallet') {
    lines = [
      `SolSpend Companion — Wallet Purchasing Power`,
      `Address: ${receipt.address || 'Demo Wallet'}`,
      `SOL Balance: ${receipt.solFormatted} SOL (${receipt.fiatFormatted})`,
      `Total Portfolio: ${receipt.totalPortfolioFormatted} ($${receipt.totalPortfolioUsd} USD)`,
      `24h SOL Delta: ${receipt.delta24hFormatted} (${receipt.change24h >= 0 ? '+' : ''}${receipt.change24h}%)`,
      `Real-World Power: ${receipt.purchasingPower?.coffees ?? 0} coffees | ${receipt.purchasingPower?.ramenBowls ?? 0} ramen bowls | ${receipt.purchasingPower?.movieTickets ?? 0} movie tickets`,
      `Timestamp: ${timestamp}`,
    ];
  } else {
    lines = [
      `SolSpend Companion — Checkout Receipt`,
      `Merchant: ${receipt.merchantLabel || 'SolSpend Merchant'}`,
      `Amount: ${receipt.fiatFormatted} (${receipt.fiatCurrency})`,
      `Pay: ${receipt.tokenAmountFormatted} ${receipt.tokenSymbol} ($${receipt.effectiveUsdValue} USD)`,
      `Base Units: ${receipt.baseUnitsStr}`,
      `24h Market Move: ${receipt.change24hBadge || '0.00%'}`,
      receipt.solanaPayUri ? `Solana Pay URI: ${receipt.solanaPayUri}` : '',
      `Timestamp: ${timestamp}`,
    ].filter(Boolean);
  }

  const payload = {
    app: 'SolSpend Companion',
    poweredBy: ['CoinGecko Public API', 'Solana Pay', 'Solana JSON-RPC'],
    mode,
    timestamp,
    ...receipt,
  };

  return {
    text: lines.join('\n'),
    json: JSON.stringify(payload, null, 2),
  };
}
