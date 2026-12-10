// LocalStorage Persistence, JSON/CSV Import & Export, and CSE Directory Loader
const STORAGE_KEY = 'cse_dividend_studio_state_v2';
const DIRECTORY_STORAGE_KEY = 'cse_dividend_studio_directory_v2';

const StorageManager = {
  async loadDirectory() {
    const cached = localStorage.getItem(DIRECTORY_STORAGE_KEY);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch (e) {}
    }
    try {
      const res = await fetch('./data/cse-companies.json');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.companies)) {
          localStorage.setItem(DIRECTORY_STORAGE_KEY, JSON.stringify(data.companies));
          return data.companies;
        }
      }
    } catch (e) {}
    return [];
  },

  saveDirectory(companies) {
    localStorage.setItem(DIRECTORY_STORAGE_KEY, JSON.stringify(companies));
  },

  async loadState() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (e) {}
    }
    try {
      const res = await fetch('./data/sample-portfolio.json');
      if (res.ok) {
        const sample = await res.json();
        this.saveState(sample);
        return sample;
      }
    } catch (e) {}
    return {
      version: '2.0',
      settings: { theme: 'dark', targetYield: 8.5, reinvestRatio: 0.7, defaultWhtRate: 15 },
      holdings: [],
      dividends: []
    };
  },

  saveState(state) {
    state.updatedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  },

  exportJSON(state, directory) {
    const payload = {
      version: '2.0',
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      holdings: state.holdings,
      dividends: state.dividends,
      customCompanies: directory
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cse-dividend-portfolio-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  },

  exportCSV(state) {
    const headers = ['ID', 'Symbol', 'ExDate', 'PayDate', 'Type', 'DPS_LKR', 'Shares', 'Gross_LKR', 'WHT_Rate_Pct', 'WHT_LKR', 'Net_LKR', 'Reinvested', 'Notes'];
    const rows = state.dividends.map(d => {
      const gross = d.dps * d.shares;
      const wht = gross * ((d.whtRate || 0) / 100);
      const net = gross - wht;
      return [
        d.id, d.symbol, d.exDate, d.payDate || '', d.type,
        d.dps.toFixed(2), d.shares, gross.toFixed(2),
        d.whtRate || 0, wht.toFixed(2), net.toFixed(2),
        d.reinvested ? 'Yes' : 'No',
        `"${(d.notes || '').replace(/"/g, '""')}"`
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cse-dividends-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },

  parseCSVLine(line) {
    const result = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    result.push(cur.trim());
    return result;
  },

  importCSVText(text, currentState) {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) return currentState;
    const headerCols = this.parseCSVLine(lines[0]).map(h => h.toLowerCase());
    const idxSym = headerCols.indexOf('symbol');
    const idxEx = headerCols.indexOf('exdate');
    const idxPay = headerCols.indexOf('paydate');
    const idxType = headerCols.indexOf('type');
    const idxDps = headerCols.findIndex(h => h.startsWith('dps'));
    const idxShares = headerCols.indexOf('shares');
    const idxWht = headerCols.findIndex(h => h.startsWith('wht_rate'));
    const idxReinv = headerCols.indexOf('reinvested');
    const idxNotes = headerCols.indexOf('notes');

    const next = { ...currentState, dividends: [...currentState.dividends] };
    for (let i = 1; i < lines.length; i++) {
      const cols = this.parseCSVLine(lines[i]);
      const sym = (cols[idxSym] || '').toUpperCase();
      if (!sym) continue;
      const dps = parseFloat(cols[idxDps]) || 0;
      const shares = parseFloat(cols[idxShares]) || 0;
      const whtRate = idxWht >= 0 ? (parseFloat(cols[idxWht]) || 0) : (next.settings.defaultWhtRate || 15);
      const reinvVal = (cols[idxReinv] || '').toLowerCase();
      next.dividends.push({
        id: 'csv-' + Date.now() + '-' + i,
        symbol: sym,
        exDate: cols[idxEx] || new Date().toISOString().slice(0, 10),
        payDate: idxPay >= 0 ? cols[idxPay] : '',
        type: (idxType >= 0 && cols[idxType]) ? cols[idxType] : 'Cash',
        dps,
        shares,
        whtRate,
        reinvested: reinvVal === 'yes' || reinvVal === 'true' || reinvVal === '1',
        notes: idxNotes >= 0 ? cols[idxNotes] : 'Imported via CSV'
      });
    }
    return next;
  }
};
