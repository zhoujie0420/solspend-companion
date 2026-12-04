import {
  DEFAULT_MERCHANT_ADDRESS,
  FALLBACK_PRICES,
  SUPPORTED_FIATS,
  SUPPORTED_TOKENS,
  buildSolanaPayUri,
  convertFiatToToken,
  evaluateWalletHoldings,
  formatFiat,
  formatReceiptSummary,
  isValidSolanaAddress,
  splitBill,
} from './solspend-engine.mjs';
import { generateQrSvg } from './qr.mjs';

const COINGECKO_PRICE_URL =
  'https://api.coingecko.com/api/v3/simple/price?ids=solana,usd-coin,bonk,jupiter-exchange-solana,raydium,pudgy-penguins&vs_currencies=usd,eur,gbp,jpy,sgd,cny&include_24hr_change=true';
const SOLANA_MAINNET_RPC = 'https://api.mainnet-beta.solana.com';

const WALLET_DEMOS = {
  consumer: {
    label: 'Everyday Consumer',
    address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    lamports: 12_500_000_000,
    splBalances: [
      { tokenId: 'USDC', amount: 185 },
      { tokenId: 'JUP', amount: 140 },
      { tokenId: 'BONK', amount: 1_500_000 },
    ],
  },
  traveler: {
    label: 'Weekend Traveler',
    address: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
    lamports: 3_400_000_000,
    splBalances: [
      { tokenId: 'USDC', amount: 95 },
      { tokenId: 'PENGU', amount: 1_200 },
    ],
  },
  patron: {
    label: 'Cafe Patron',
    address: 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg',
    lamports: 48_200_000_000,
    splBalances: [
      { tokenId: 'USDC', amount: 1_250 },
      { tokenId: 'RAY', amount: 180 },
      { tokenId: 'JUP', amount: 650 },
    ],
  },
};

const DEMO_EPOCH_INFO = {
  epoch: 712,
  slotIndex: 285_120,
  slotsInEpoch: 432_000,
  absoluteSlot: 307_869_120,
  transactionCount: 351_240_000_000,
};

const state = {
  mode: 'pay',
  prices: structuredClone(FALLBACK_PRICES),
  priceSource: 'fallback', // 'live' | 'fallback'
  lastPriceSync: null,
  epochInfo: { ...DEMO_EPOCH_INFO },
  rpcSource: 'fallback', // 'live' | 'fallback'

  pay: {
    fiatAmount: 18.5,
    fiatCurrency: 'USD',
    tokenId: 'SOL',
    label: 'Blue Bottle Coffee',
    message: 'Iced Oat Latte & Croissant',
    memo: 'solspend-order-104',
    recipient: DEFAULT_MERCHANT_ADDRESS,
  },

  split: {
    totalFiat: 13200,
    fiatCurrency: 'JPY',
    tipPercent: 10,
    peopleCount: 4,
    tokenId: 'SOL',
    merchantLabel: 'Tokyo Ramen Night',
    recipient: DEFAULT_MERCHANT_ADDRESS,
    selectedFriendIndex: 0,
    paidIndices: new Set(),
  },

  wallet: {
    address: WALLET_DEMOS.consumer.address,
    lamports: WALLET_DEMOS.consumer.lamports,
    splBalances: [...WALLET_DEMOS.consumer.splBalances],
    fiatCurrency: 'USD',
    sourceLabel: 'Demo Preset (Everyday Consumer)',
    recentReceipts: [
      { title: 'Blue Bottle Coffee', fiat: '$18.50 USD', token: '0.0998 SOL', time: 'Today, 09:14' },
      { title: 'Tokyo Ramen Night (Split 1/4)', fiat: '¥3,630 JPY', token: '0.1288 SOL', time: 'Yesterday' },
      { title: 'Metro Airport Express', fiat: 'S$22.00 SGD', token: '16.34 USDC', time: '2 days ago' },
    ],
  },
};

// DOM references
const els = {
  cgStatusDot: document.getElementById('cg-status-dot'),
  cgStatusText: document.getElementById('cg-status-text'),
  rpcStatusText: document.getElementById('rpc-status-text'),
  refreshFeedsBtn: document.getElementById('refresh-feeds-btn'),
  tickerStrip: document.getElementById('ticker-strip'),
  modeTabs: Array.from(document.querySelectorAll('.mode-tab')),
  views: {
    pay: document.getElementById('view-pay'),
    split: document.getElementById('view-split'),
    wallet: document.getElementById('view-wallet'),
  },

  // Pay
  payAmount: document.getElementById('pay-amount'),
  payFiat: document.getElementById('pay-fiat'),
  payTokenGrid: document.getElementById('pay-token-grid'),
  payLabel: document.getElementById('pay-label'),
  payMemo: document.getElementById('pay-memo'),
  payMessage: document.getElementById('pay-message'),
  payRecipient: document.getElementById('pay-recipient'),
  payAddressHint: document.getElementById('pay-address-hint'),
  payChangeBadge: document.getElementById('pay-change-badge'),
  payTokenOutput: document.getElementById('pay-token-output'),
  payFiatOutput: document.getElementById('pay-fiat-output'),
  payUsdOutput: document.getElementById('pay-usd-output'),
  payBaseUnits: document.getElementById('pay-base-units'),
  payUnitRate: document.getElementById('pay-unit-rate'),
  payQrContainer: document.getElementById('pay-qr-container'),
  payUriOutput: document.getElementById('pay-uri-output'),
  payCopyUri: document.getElementById('pay-copy-uri'),
  payOpenWallet: document.getElementById('pay-open-wallet'),
  payExportReceipt: document.getElementById('pay-export-receipt'),

  // Split
  splitTotal: document.getElementById('split-total'),
  splitFiat: document.getElementById('split-fiat'),
  splitTipLabel: document.getElementById('split-tip-label'),
  splitTipPills: document.getElementById('split-tip-pills'),
  splitPeopleMinus: document.getElementById('split-people-minus'),
  splitPeoplePlus: document.getElementById('split-people-plus'),
  splitPeopleValue: document.getElementById('split-people-value'),
  splitTokenGrid: document.getElementById('split-token-grid'),
  splitLabel: document.getElementById('split-label'),
  splitRecipient: document.getElementById('split-recipient'),
  splitSummaryBanner: document.getElementById('split-summary-banner'),
  splitExportBtn: document.getElementById('split-export-btn'),
  splitPaidCounter: document.getElementById('split-paid-counter'),
  splitActiveQr: document.getElementById('split-active-qr'),
  splitQrTitle: document.getElementById('split-qr-title'),
  splitQrAmount: document.getElementById('split-qr-amount'),
  splitQrUri: document.getElementById('split-qr-uri'),
  splitFriendCards: document.getElementById('split-friend-cards'),

  // Wallet
  walletSourceBadge: document.getElementById('wallet-source-badge'),
  connectPhantomBtn: document.getElementById('connect-phantom-btn'),
  walletAddressInput: document.getElementById('wallet-address-input'),
  walletFiat: document.getElementById('wallet-fiat'),
  walletFetchBtn: document.getElementById('wallet-fetch-btn'),
  walletExportBtn: document.getElementById('wallet-export-btn'),
  walletStatsGrid: document.getElementById('wallet-stats-grid'),
  walletNetworkCard: document.getElementById('wallet-network-card'),
  walletPowerGrid: document.getElementById('wallet-power-grid'),
  walletHoldingsList: document.getElementById('wallet-holdings-list'),
  walletReceiptsList: document.getElementById('wallet-receipts-list'),

  // Toast & Dialog
  toast: document.getElementById('toast'),
  receiptDialog: document.getElementById('receipt-dialog'),
  closeDialogBtn: document.getElementById('close-dialog-btn'),
  dialogTextOutput: document.getElementById('dialog-text-output'),
  dialogJsonOutput: document.getElementById('dialog-json-output'),
  dialogCopyText: document.getElementById('dialog-copy-text'),
  dialogCopyJson: document.getElementById('dialog-copy-json'),
};

let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
}

async function copyText(text, label = 'Copied to clipboard') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
  } catch {
    showToast('Clipboard unavailable in this context');
  }
}

function openReceiptModal(summaryObj) {
  const formatted = formatReceiptSummary(summaryObj);
  els.dialogTextOutput.textContent = formatted.text;
  els.dialogJsonOutput.textContent = formatted.json;
  if (typeof els.receiptDialog.showModal === 'function') {
    els.receiptDialog.showModal();
  } else {
    copyText(formatted.text, 'Receipt copied to clipboard');
  }
}

function populateFiatSelects() {
  const optionsHtml = Object.values(SUPPORTED_FIATS)
    .map((f) => `<option value="${f.code}">${f.code} (${f.symbol}) — ${f.name}</option>`)
    .join('');
  els.payFiat.innerHTML = optionsHtml;
  els.splitFiat.innerHTML = optionsHtml;
  els.walletFiat.innerHTML = optionsHtml;
}

function activeCurrencyForStrip() {
  if (state.mode === 'split') return state.split.fiatCurrency;
  if (state.mode === 'wallet') return state.wallet.fiatCurrency;
  return state.pay.fiatCurrency;
}

function renderStatusAndTicker() {
  const isLive = state.priceSource === 'live';
  els.cgStatusDot.className = `dot ${isLive ? 'dot-live' : 'dot-fallback'}`;
  els.cgStatusText.textContent = isLive ? 'CoinGecko Live' : 'CoinGecko Fallback';

  const ep = state.epochInfo?.epoch;
  els.rpcStatusText.textContent =
    state.rpcSource === 'live' && ep ? `Solana Epoch #${ep} (Live)` : `Solana Epoch #${ep ?? 712}`;

  const fiat = activeCurrencyForStrip();
  const fiatKey = fiat.toLowerCase();

  els.tickerStrip.innerHTML = Object.values(SUPPORTED_TOKENS)
    .map((token) => {
      const entry = state.prices[token.id] || FALLBACK_PRICES[token.id];
      const price = Number(entry[fiatKey] ?? entry.usd ?? 0);
      const change = Number(entry[`${fiatKey}_24h_change`] ?? entry.usd_24h_change ?? 0);
      const priceStr =
        price < 0.01
          ? `${SUPPORTED_FIATS[fiat].symbol}${price.toFixed(6)}`
          : formatFiat(price, fiat);
      const deltaClass = change >= 0 ? 'delta-up' : 'delta-down';
      const deltaSign = change >= 0 ? '+' : '';
      return `
        <div class="ticker-item">
          <div class="ticker-left">
            <span class="ticker-badge" style="background:${token.badgeColor}">${token.symbol.slice(0, 3)}</span>
            <div>
              <div class="ticker-sym">${token.symbol}</div>
              <div class="ticker-price">${priceStr}</div>
            </div>
          </div>
          <span class="delta-pill ${deltaClass}">${deltaSign}${change.toFixed(2)}%</span>
        </div>
      `;
    })
    .join('');
}

function renderTokenGrid(container, selectedSymbol, fiatCurrency, onSelect) {
  const fiatKey = fiatCurrency.toLowerCase();
  container.innerHTML = Object.values(SUPPORTED_TOKENS)
    .map((token) => {
      const entry = state.prices[token.id] || FALLBACK_PRICES[token.id];
      const unitPrice = Number(entry[fiatKey] ?? entry.usd ?? 0);
      const change = Number(entry[`${fiatKey}_24h_change`] ?? entry.usd_24h_change ?? 0);
      const active = token.symbol === selectedSymbol ? 'active' : '';
      const sign = change >= 0 ? '+' : '';
      const priceLabel =
        unitPrice < 0.01
          ? `${SUPPORTED_FIATS[fiatCurrency].symbol}${unitPrice.toFixed(5)}`
          : formatFiat(unitPrice, fiatCurrency);
      return `
        <button type="button" class="token-btn ${active}" data-token="${token.symbol}">
          <div class="token-btn-top">
            <span>${token.symbol}</span>
            <span style="color:${change >= 0 ? '#059669' : '#dc2626'};font-size:0.74rem">${sign}${change.toFixed(1)}%</span>
          </div>
          <div class="token-btn-sub">${priceLabel}</div>
        </button>
      `;
    })
    .join('');

  container.querySelectorAll('.token-btn').forEach((btn) => {
    btn.addEventListener('click', () => onSelect(btn.dataset.token));
  });
}

function renderPayView() {
  els.payAmount.value = String(state.pay.fiatAmount);
  els.payFiat.value = state.pay.fiatCurrency;
  els.payLabel.value = state.pay.label;
  els.payMemo.value = state.pay.memo;
  els.payMessage.value = state.pay.message;
  els.payRecipient.value = state.pay.recipient;

  renderTokenGrid(els.payTokenGrid, state.pay.tokenId, state.pay.fiatCurrency, (sym) => {
    state.pay.tokenId = sym;
    renderPayView();
  });

  const validRecipient = isValidSolanaAddress(state.pay.recipient);
  els.payAddressHint.textContent = validRecipient
    ? '✓ Valid Solana base58 address'
    : '⚠ Enter a valid 32–44 char Solana base58 address';
  els.payAddressHint.className = `field-hint ${validRecipient ? '' : 'error'}`;

  const safeAmount = Math.max(0, Number(state.pay.fiatAmount) || 0);
  const quote = convertFiatToToken({
    fiatAmount: safeAmount,
    fiatCurrency: state.pay.fiatCurrency,
    tokenId: state.pay.tokenId,
    prices: state.prices,
  });

  els.payTokenOutput.textContent = `${quote.tokenAmountFormatted} ${quote.tokenSymbol}`;
  els.payFiatOutput.textContent = `${quote.fiatFormatted} ${quote.fiatCurrency}`;
  els.payUsdOutput.textContent = `≈ $${quote.effectiveUsdValue.toFixed(2)} USD`;
  els.payBaseUnits.textContent = quote.baseUnitsStr;
  const unitPriceLabel =
    quote.unitPriceFiat < 0.01
      ? `${SUPPORTED_FIATS[quote.fiatCurrency].symbol}${quote.unitPriceFiat.toFixed(6)}`
      : formatFiat(quote.unitPriceFiat, quote.fiatCurrency);
  els.payUnitRate.textContent = `${unitPriceLabel} / ${quote.tokenSymbol}`;

  els.payChangeBadge.textContent = `${quote.change24hBadge} (24h)`;
  els.payChangeBadge.className = `badge ${quote.change24h >= 0 ? 'badge-mint' : ''}`;

  const recipientToUse = validRecipient ? state.pay.recipient.trim() : DEFAULT_MERCHANT_ADDRESS;
  const uri = buildSolanaPayUri({
    recipient: recipientToUse,
    amountToken: quote.tokenAmountFormatted,
    splTokenMint: quote.splTokenMint,
    label: state.pay.label,
    message: state.pay.message,
    memo: state.pay.memo,
  });

  els.payUriOutput.textContent = uri;
  els.payOpenWallet.href = uri;
  els.payQrContainer.innerHTML = generateQrSvg(uri);

  state.pay.lastQuote = {
    mode: 'pay',
    merchantLabel: state.pay.label,
    ...quote,
    solanaPayUri: uri,
  };
}

function renderSplitView() {
  els.splitTotal.value = String(state.split.totalFiat);
  els.splitFiat.value = state.split.fiatCurrency;
  els.splitTipLabel.textContent = `${state.split.tipPercent}%`;
  els.splitPeopleValue.textContent = String(state.split.peopleCount);
  els.splitLabel.value = state.split.merchantLabel;
  els.splitRecipient.value = state.split.recipient;

  els.splitTipPills.querySelectorAll('.chip').forEach((chip) => {
    chip.classList.toggle('active', Number(chip.dataset.tip) === state.split.tipPercent);
  });

  renderTokenGrid(els.splitTokenGrid, state.split.tokenId, state.split.fiatCurrency, (sym) => {
    state.split.tokenId = sym;
    renderSplitView();
  });

  const safeTotal = Math.max(0.01, Number(state.split.totalFiat) || 1);
  const split = splitBill({
    totalFiat: safeTotal,
    fiatCurrency: state.split.fiatCurrency,
    tipPercent: state.split.tipPercent,
    peopleCount: state.split.peopleCount,
    tokenId: state.split.tokenId,
    prices: state.prices,
    merchantLabel: state.split.merchantLabel,
    recipient: state.split.recipient,
  });

  state.split.lastResult = split;
  if (state.split.selectedFriendIndex >= split.shares.length) {
    state.split.selectedFriendIndex = 0;
  }

  els.splitSummaryBanner.innerHTML = `
    <div class="split-summary-top">
      <span>Total + Tip: ${split.grandTotalFormatted}</span>
      <span>Per Person: ${split.perPersonFiatFormatted} (~${split.perPersonTokenFormatted} ${split.tokenSymbol})</span>
    </div>
    <div class="split-summary-note">${split.roundingNote}</div>
  `;

  const paidCount = Array.from(state.split.paidIndices).filter((i) => i < split.shares.length).length;
  els.splitPaidCounter.textContent = `${paidCount} / ${split.shares.length} Paid`;

  const selectedShare = split.shares[state.split.selectedFriendIndex] || split.shares[0];
  els.splitQrTitle.textContent = `${selectedShare.label} — ${split.merchantLabel}`;
  els.splitQrAmount.textContent = `${selectedShare.fiatFormatted} • ${selectedShare.tokenAmountFormatted} ${split.tokenSymbol}`;
  els.splitQrUri.textContent = selectedShare.solanaPayUri;
  els.splitActiveQr.innerHTML = generateQrSvg(selectedShare.solanaPayUri);

  els.splitFriendCards.innerHTML = split.shares
    .map((share, idx) => {
      const isPaid = state.split.paidIndices.has(idx);
      const isQrActive = idx === state.split.selectedFriendIndex;
      const remBadge = share.adjustedForRemainder ? '<span class="badge badge-purple">+1¢ adj</span>' : '';
      return `
        <div class="friend-card ${isPaid ? 'is-paid' : ''} ${isQrActive ? 'active-qr' : ''}">
          <div class="friend-info">
            <h4>${share.label} ${remBadge} ${isPaid ? '<span class="badge badge-mint">Paid</span>' : ''}</h4>
            <div class="friend-sub">${share.fiatFormatted} • <strong>${share.tokenAmountFormatted} ${split.tokenSymbol}</strong></div>
          </div>
          <div class="friend-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-friend-qr="${idx}">QR</button>
            <button type="button" class="btn btn-ghost btn-sm" data-friend-copy="${idx}">Copy URI</button>
            <button type="button" class="btn ${isPaid ? 'btn-mint' : 'btn-primary'} btn-sm" data-friend-paid="${idx}">
              ${isPaid ? '✓ Paid' : 'Mark Paid'}
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  els.splitFriendCards.querySelectorAll('[data-friend-qr]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.split.selectedFriendIndex = Number(btn.dataset.friendQr);
      renderSplitView();
    });
  });

  els.splitFriendCards.querySelectorAll('[data-friend-copy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.friendCopy);
      const share = split.shares[idx];
      if (share) copyText(share.solanaPayUri, `Copied ${share.label} Solana Pay URI`);
    });
  });

  els.splitFriendCards.querySelectorAll('[data-friend-paid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.friendPaid);
      if (state.split.paidIndices.has(idx)) {
        state.split.paidIndices.delete(idx);
      } else {
        state.split.paidIndices.add(idx);
      }
      renderSplitView();
    });
  });
}

function renderWalletView() {
  els.walletAddressInput.value = state.wallet.address;
  els.walletFiat.value = state.wallet.fiatCurrency;
  els.walletSourceBadge.textContent = state.wallet.sourceLabel;

  const evalResult = evaluateWalletHoldings({
    lamports: state.wallet.lamports,
    epochInfo: state.epochInfo,
    prices: state.prices,
    fiatCurrency: state.wallet.fiatCurrency,
    splBalances: state.wallet.splBalances,
  });

  state.wallet.lastEval = {
    mode: 'wallet',
    address: state.wallet.address,
    ...evalResult,
  };

  els.walletStatsGrid.innerHTML = `
    <div class="stat-tile">
      <div class="stat-label">SOL Balance</div>
      <div class="stat-value">${evalResult.solFormatted} SOL</div>
    </div>
    <div class="stat-tile">
      <div class="stat-label">SOL Value (${evalResult.fiatCurrency})</div>
      <div class="stat-value">${evalResult.fiatFormatted}</div>
    </div>
    <div class="stat-tile">
      <div class="stat-label">Total Portfolio Power</div>
      <div class="stat-value">${evalResult.totalPortfolioFormatted}</div>
    </div>
    <div class="stat-tile">
      <div class="stat-label">24h SOL Delta</div>
      <div class="stat-value" style="color:${evalResult.change24h >= 0 ? '#059669' : '#dc2626'}">
        ${evalResult.delta24hFormatted} (${evalResult.change24h >= 0 ? '+' : ''}${evalResult.change24h}%)
      </div>
    </div>
  `;

  const net = evalResult.networkStatus;
  const pct = net.epochProgressPercent ?? 66;
  els.walletNetworkCard.innerHTML = `
    <div class="network-row">
      <span>Solana Mainnet Epoch <strong>#${net.epoch ?? '—'}</strong></span>
      <span>${net.congestionLabel}</span>
    </div>
    <div class="progress-track">
      <div class="progress-fill" style="width: ${Math.min(100, Math.max(4, pct))}%"></div>
    </div>
    <div class="network-row" style="margin-bottom:0;color:#cbd5e1;font-size:0.78rem">
      <span>Epoch progress: ${pct}%</span>
      <span>Est. transfer fee: ~$${net.estimatedFeeUsd.toFixed(5)} USD</span>
    </div>
  `;

  const pp = evalResult.purchasingPower;
  els.walletPowerGrid.innerHTML = `
    <div class="power-card">
      <div class="power-emoji">☕</div>
      <div>
        <div class="power-count">${pp.coffees.toLocaleString()}</div>
        <div class="power-label">Specialty Coffees (~$5)</div>
      </div>
    </div>
    <div class="power-card">
      <div class="power-emoji">🍜</div>
      <div>
        <div class="power-count">${pp.ramenBowls.toLocaleString()}</div>
        <div class="power-label">Ramen Bowls (~$15)</div>
      </div>
    </div>
    <div class="power-card">
      <div class="power-emoji">🎬</div>
      <div>
        <div class="power-count">${pp.movieTickets.toLocaleString()}</div>
        <div class="power-label">Movie Tickets (~$18)</div>
      </div>
    </div>
    <div class="power-card">
      <div class="power-emoji">✈️</div>
      <div>
        <div class="power-count">${pp.weekendFlights.toLocaleString()}</div>
        <div class="power-label">Weekend Flights (~$250)</div>
      </div>
    </div>
  `;

  const solRow = `
    <div class="list-row">
      <span><strong>SOL</strong> (Native)</span>
      <span>${evalResult.solFormatted} SOL • <strong>${evalResult.fiatFormatted}</strong></span>
    </div>
  `;
  const splRows = evalResult.splBalances
    .map(
      (b) => `
      <div class="list-row">
        <span><strong>${b.symbol}</strong> (${b.name})</span>
        <span>${b.amount.toLocaleString()} ${b.symbol} • <strong>${b.fiatFormatted}</strong></span>
      </div>
    `
    )
    .join('');
  els.walletHoldingsList.innerHTML = solRow + splRows;

  els.walletReceiptsList.innerHTML = state.wallet.recentReceipts
    .map(
      (r) => `
      <div class="list-row">
        <div>
          <strong>${r.title}</strong>
          <div style="font-size:0.75rem;color:#64748b">${r.time}</div>
        </div>
        <div style="text-align:right">
          <strong>${r.fiat}</strong>
          <div style="font-size:0.75rem;color:#6d28d9">${r.token}</div>
        </div>
      </div>
    `
    )
    .join('');
}

function switchMode(mode) {
  if (!['pay', 'split', 'wallet'].includes(mode)) return;
  state.mode = mode;

  els.modeTabs.forEach((tab) => {
    const active = tab.dataset.mode === mode;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  Object.entries(els.views).forEach(([key, section]) => {
    section.classList.toggle('active', key === mode);
  });

  renderAll();
}

function renderAll() {
  renderStatusAndTicker();
  renderPayView();
  renderSplitView();
  renderWalletView();
}

async function fetchCoinGeckoPrices() {
  try {
    const res = await fetch(COINGECKO_PRICE_URL, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.solana && data.solana.usd) {
      state.prices = { ...FALLBACK_PRICES, ...data };
      state.priceSource = 'live';
      state.lastPriceSync = new Date().toISOString();
    } else {
      throw new Error('Unexpected CoinGecko payload');
    }
  } catch {
    state.priceSource = 'fallback';
  }
  renderAll();
}

async function rpcCall(method, params = []) {
  const res = await fetch(SOLANA_MAINNET_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || 'RPC error');
  return json.result;
}

async function fetchEpochInfo() {
  try {
    const info = await rpcCall('getEpochInfo', [{ commitment: 'confirmed' }]);
    if (info && typeof info.epoch === 'number') {
      state.epochInfo = info;
      state.rpcSource = 'live';
    }
  } catch {
    state.rpcSource = 'fallback';
  }
  renderAll();
}

async function fetchWalletBalance(address) {
  if (!isValidSolanaAddress(address)) {
    showToast('Please enter a valid Solana base58 public key');
    return;
  }
  const cleanAddr = address.trim();
  state.wallet.address = cleanAddr;

  try {
    const [balResult, epochResult] = await Promise.all([
      rpcCall('getBalance', [cleanAddr, { commitment: 'confirmed' }]),
      rpcCall('getEpochInfo', [{ commitment: 'confirmed' }]),
    ]);
    if (balResult && typeof balResult.value === 'number') {
      state.wallet.lamports = balResult.value;
      state.wallet.splBalances = [];
      state.wallet.sourceLabel = 'Live Mainnet RPC';
      state.rpcSource = 'live';
      if (epochResult && typeof epochResult.epoch === 'number') {
        state.epochInfo = epochResult;
      }
      showToast('Fetched live Solana Mainnet balance');
    }
  } catch {
    state.wallet.sourceLabel = 'Fallback / Demo Mode (RPC Rate-Limited)';
    showToast('Mainnet RPC unreachable; keeping cached balance');
  }
  renderAll();
}

async function connectPhantom() {
  const provider = window.solana;
  if (!provider || !provider.isPhantom) {
    showToast('Phantom not detected — loaded Demo Wallet instead');
    const demo = WALLET_DEMOS.consumer;
    state.wallet.address = demo.address;
    state.wallet.lamports = demo.lamports;
    state.wallet.splBalances = [...demo.splBalances];
    state.wallet.sourceLabel = 'Demo Preset (No Extension)';
    renderWalletView();
    return;
  }

  try {
    const resp = await provider.connect();
    const pubkey = resp.publicKey.toString();
    state.wallet.sourceLabel = 'Phantom Connected';
    await fetchWalletBalance(pubkey);
  } catch {
    showToast('Phantom connection cancelled');
  }
}

function bindEvents() {
  els.modeTabs.forEach((tab) => {
    tab.addEventListener('click', () => switchMode(tab.dataset.mode));
  });

  els.refreshFeedsBtn.addEventListener('click', async () => {
    showToast('Refreshing CoinGecko & Solana RPC…');
    await Promise.all([fetchCoinGeckoPrices(), fetchEpochInfo()]);
    showToast('Feeds refreshed');
  });

  // Pay listeners
  document.querySelectorAll('[data-pay-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.payPreset;
      if (p === 'coffee') {
        Object.assign(state.pay, {
          fiatAmount: 6.5,
          fiatCurrency: 'USD',
          tokenId: 'SOL',
          label: 'Sightglass Coffee',
          message: 'Cortado & Almond Croissant',
        });
      } else if (p === 'lunch') {
        Object.assign(state.pay, {
          fiatAmount: 24.0,
          fiatCurrency: 'USD',
          tokenId: 'USDC',
          label: 'Sweetgreen Market',
          message: 'Harvest Bowl Lunch',
        });
      } else if (p === 'ramen') {
        Object.assign(state.pay, {
          fiatAmount: 3800,
          fiatCurrency: 'JPY',
          tokenId: 'SOL',
          label: 'Ichiran Shibuya',
          message: 'Tonkotsu Ramen Set',
        });
      } else if (p === 'dinner') {
        Object.assign(state.pay, {
          fiatAmount: 85.0,
          fiatCurrency: 'EUR',
          tokenId: 'JUP',
          label: 'Bistro Marais',
          message: 'Dinner for Two',
        });
      }
      renderAll();
    });
  });

  els.payAmount.addEventListener('input', () => {
    state.pay.fiatAmount = els.payAmount.value;
    renderPayView();
  });
  els.payFiat.addEventListener('change', () => {
    state.pay.fiatCurrency = els.payFiat.value;
    renderAll();
  });
  els.payLabel.addEventListener('input', () => {
    state.pay.label = els.payLabel.value;
    renderPayView();
  });
  els.payMemo.addEventListener('input', () => {
    state.pay.memo = els.payMemo.value;
    renderPayView();
  });
  els.payMessage.addEventListener('input', () => {
    state.pay.message = els.payMessage.value;
    renderPayView();
  });
  els.payRecipient.addEventListener('input', () => {
    state.pay.recipient = els.payRecipient.value;
    renderPayView();
  });

  els.payCopyUri.addEventListener('click', () => {
    copyText(els.payUriOutput.textContent, 'Copied Solana Pay URI');
  });
  els.payExportReceipt.addEventListener('click', () => {
    if (state.pay.lastQuote) openReceiptModal(state.pay.lastQuote);
  });

  // Split listeners
  document.querySelectorAll('[data-split-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.splitPreset;
      state.split.paidIndices.clear();
      state.split.selectedFriendIndex = 0;
      if (p === 'ramen') {
        Object.assign(state.split, {
          totalFiat: 13200,
          fiatCurrency: 'JPY',
          tipPercent: 10,
          peopleCount: 4,
          tokenId: 'SOL',
          merchantLabel: 'Tokyo Ramen Night',
        });
      } else if (p === 'brunch') {
        Object.assign(state.split, {
          totalFiat: 168,
          fiatCurrency: 'USD',
          tipPercent: 18,
          peopleCount: 6,
          tokenId: 'USDC',
          merchantLabel: 'NYC Brunch Club',
        });
      } else if (p === 'satay') {
        Object.assign(state.split, {
          totalFiat: 92,
          fiatCurrency: 'SGD',
          tipPercent: 10,
          peopleCount: 4,
          tokenId: 'JUP',
          merchantLabel: 'Singapore Satay Street',
        });
      }
      renderAll();
    });
  });

  els.splitTotal.addEventListener('input', () => {
    state.split.totalFiat = els.splitTotal.value;
    renderSplitView();
  });
  els.splitFiat.addEventListener('change', () => {
    state.split.fiatCurrency = els.splitFiat.value;
    renderAll();
  });
  els.splitTipPills.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.split.tipPercent = Number(chip.dataset.tip);
      renderSplitView();
    });
  });
  els.splitPeopleMinus.addEventListener('click', () => {
    state.split.peopleCount = Math.max(2, state.split.peopleCount - 1);
    renderSplitView();
  });
  els.splitPeoplePlus.addEventListener('click', () => {
    state.split.peopleCount = Math.min(8, state.split.peopleCount + 1);
    renderSplitView();
  });
  els.splitLabel.addEventListener('input', () => {
    state.split.merchantLabel = els.splitLabel.value;
    renderSplitView();
  });
  els.splitRecipient.addEventListener('input', () => {
    state.split.recipient = els.splitRecipient.value;
    renderSplitView();
  });
  els.splitExportBtn.addEventListener('click', () => {
    if (state.split.lastResult) openReceiptModal({ mode: 'split', ...state.split.lastResult });
  });

  // Wallet listeners
  els.connectPhantomBtn.addEventListener('click', connectPhantom);
  document.querySelectorAll('[data-wallet-demo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const demo = WALLET_DEMOS[btn.dataset.walletDemo];
      if (!demo) return;
      state.wallet.address = demo.address;
      state.wallet.lamports = demo.lamports;
      state.wallet.splBalances = [...demo.splBalances];
      state.wallet.sourceLabel = `Demo Preset (${demo.label})`;
      renderWalletView();
    });
  });
  els.walletFiat.addEventListener('change', () => {
    state.wallet.fiatCurrency = els.walletFiat.value;
    renderAll();
  });
  els.walletFetchBtn.addEventListener('click', () => {
    fetchWalletBalance(els.walletAddressInput.value);
  });
  els.walletExportBtn.addEventListener('click', () => {
    if (state.wallet.lastEval) openReceiptModal(state.wallet.lastEval);
  });

  // Dialog listeners
  els.closeDialogBtn.addEventListener('click', () => els.receiptDialog.close());
  els.dialogCopyText.addEventListener('click', () =>
    copyText(els.dialogTextOutput.textContent, 'Copied receipt text')
  );
  els.dialogCopyJson.addEventListener('click', () =>
    copyText(els.dialogJsonOutput.textContent, 'Copied receipt JSON')
  );
}

/**
 * Deterministic demo switcher for automated screenshot captures & walkthroughs.
 * Supports 'pay', 'split', and 'wallet'.
 */
window.__solspendDemo = function __solspendDemo(mode = 'pay') {
  if (mode === 'pay') {
    Object.assign(state.pay, {
      fiatAmount: 18.5,
      fiatCurrency: 'USD',
      tokenId: 'SOL',
      label: 'Blue Bottle Coffee',
      message: 'Iced Oat Latte & Croissant',
      memo: 'solspend-order-104',
      recipient: DEFAULT_MERCHANT_ADDRESS,
    });
  } else if (mode === 'split') {
    state.split.paidIndices = new Set([0]);
    state.split.selectedFriendIndex = 1;
    Object.assign(state.split, {
      totalFiat: 13200,
      fiatCurrency: 'JPY',
      tipPercent: 10,
      peopleCount: 4,
      tokenId: 'SOL',
      merchantLabel: 'Tokyo Ramen Night',
      recipient: DEFAULT_MERCHANT_ADDRESS,
    });
  } else if (mode === 'wallet') {
    const demo = WALLET_DEMOS.consumer;
    state.wallet.address = demo.address;
    state.wallet.lamports = demo.lamports;
    state.wallet.splBalances = [...demo.splBalances];
    state.wallet.fiatCurrency = 'USD';
    state.wallet.sourceLabel = 'Demo Preset (Everyday Consumer)';
  }
  switchMode(mode);
  return { mode: state.mode, priceSource: state.priceSource, rpcSource: state.rpcSource };
};

// Initialize app
populateFiatSelects();
bindEvents();
renderAll();
fetchCoinGeckoPrices();
fetchEpochInfo();
